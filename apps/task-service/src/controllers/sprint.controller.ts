import type { Response } from "express";
import { z } from "zod";
import { publishActivity } from "@pmtool/shared-utils";
import { prisma } from "../lib/prisma";
import { canAccessSpace } from "../lib/spaceAccess";
import type { AuthedRequest } from "../middleware/requireAuth";

const createSprintSchema = z.object({
  name: z.string().min(1),
  startDate: z.coerce.date(),
  endDate: z.coerce.date(),
  goal: z.string().optional(),
  spaceId: z.string().uuid().optional(),
});

const updateSprintSchema = z.object({
  name: z.string().min(1).optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
  goal: z.string().optional(),
  status: z.enum(["PLANNED", "ACTIVE", "COMPLETED"]).optional(),
});

export async function createSprint(req: AuthedRequest, res: Response) {
  const parsed = createSprintSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  if (!(await canAccessSpace(req, parsed.data.spaceId ?? null))) {
    return res.status(403).json({ error: "Not a member of this space" });
  }

  const sprint = await prisma.sprint.create({ data: parsed.data });
  return res.status(201).json(sprint);
}

export async function listSprints(req: AuthedRequest, res: Response) {
  const isAdmin = req.user!.role === "ADMIN";

  const spaceFilter = isAdmin
    ? {}
    : { OR: [{ spaceId: null }, { space: { members: { some: { userId: req.user!.userId } } } }] };

  const sprints = await prisma.sprint.findMany({
    where: spaceFilter,
    orderBy: { startDate: "desc" },
  });
  return res.json(sprints);
}

export async function getSprint(req: AuthedRequest, res: Response) {
  const sprint = await prisma.sprint.findUnique({
    where: { id: req.params.id },
    include: { tasks: true },
  });

  if (!sprint) {
    return res.status(404).json({ error: "Sprint not found" });
  }
  if (!(await canAccessSpace(req, sprint.spaceId))) {
    return res.status(403).json({ error: "Not a member of this space" });
  }

  return res.json(sprint);
}

export async function updateSprint(req: AuthedRequest, res: Response) {
  const parsed = updateSprintSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const actorId = req.user!.userId;

  const existing = await prisma.sprint.findUnique({ where: { id: req.params.id } });
  if (!existing) {
    return res.status(404).json({ error: "Sprint not found" });
  }
  if (!(await canAccessSpace(req, existing.spaceId))) {
    return res.status(403).json({ error: "Not a member of this space" });
  }

  const sprint = await prisma.sprint.update({
    where: { id: req.params.id },
    data: parsed.data,
  });

  if (parsed.data.status && parsed.data.status !== existing.status) {
    if (sprint.status === "ACTIVE") {
      await publishActivity({
        actorId,
        action: "SPRINT_STARTED",
        entityType: "Sprint",
        entityId: sprint.id,
        metadata: { name: sprint.name },
      });
    }
    if (sprint.status === "COMPLETED") {
      await publishActivity({
        actorId,
        action: "SPRINT_COMPLETED",
        entityType: "Sprint",
        entityId: sprint.id,
        metadata: { name: sprint.name },
      });
    }
  }

  return res.json(sprint);
}

/**
 * Simple burndown: total tasks vs. done tasks in the sprint, right now.
 * Good enough for an MVP. A true day-by-day burndown chart would need
 * historical snapshots (either polling this endpoint daily from the
 * frontend, or recording daily counts via a scheduled job later).
 */
export async function getSprintBurndown(req: AuthedRequest, res: Response) {
  const sprint = await prisma.sprint.findUnique({
    where: { id: req.params.id },
    include: { tasks: true },
  });

  if (!sprint) {
    return res.status(404).json({ error: "Sprint not found" });
  }
  if (!(await canAccessSpace(req, sprint.spaceId))) {
    return res.status(403).json({ error: "Not a member of this space" });
  }

  const total = sprint.tasks.length;
  const done = sprint.tasks.filter((t: { status: string }) => t.status === "DONE").length;
  const byStatus: Record<string, number> = {};
  for (const t of sprint.tasks as Array<{ status: string }>) {
    byStatus[t.status] = (byStatus[t.status] ?? 0) + 1;
  }

  return res.json({
    sprintId: sprint.id,
    startDate: sprint.startDate,
    endDate: sprint.endDate,
    totalTasks: total,
    doneTasks: done,
    remainingTasks: total - done,
    byStatus,
  });
}
