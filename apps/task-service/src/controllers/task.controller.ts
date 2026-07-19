import type { Response } from "express";
import { z } from "zod";
import { publishActivity } from "@pmtool/shared-utils";
import { prisma } from "../lib/prisma";
import { canAccessSpace } from "../lib/spaceAccess";
import type { AuthedRequest } from "../middleware/requireAuth";

const createTaskSchema = z.object({
  title: z.string().min(1),
  description: z.string().optional(),
  priority: z.enum(["LOW", "MEDIUM", "HIGH"]).optional(),
  assigneeId: z.string().uuid().optional(),
  sprintId: z.string().uuid().optional(),
  spaceId: z.string().uuid().optional(),
});

const updateTaskSchema = z.object({
  title: z.string().min(1).optional(),
  description: z.string().optional(),
  status: z.enum(["OPEN", "IN_PROGRESS", "IN_REVIEW", "DONE"]).optional(),
  priority: z.enum(["LOW", "MEDIUM", "HIGH"]).optional(),
  assigneeId: z.string().uuid().nullable().optional(),
  sprintId: z.string().uuid().nullable().optional(),
});

const listQuerySchema = z.object({
  status: z.enum(["OPEN", "IN_PROGRESS", "IN_REVIEW", "DONE"]).optional(),
  assigneeId: z.string().uuid().optional(),
  sprintId: z.string().uuid().optional(),
  spaceId: z.string().uuid().optional(),
});

export async function createTask(req: AuthedRequest, res: Response) {
  const parsed = createTaskSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const actorId = req.user!.userId;
  const { sprintId, spaceId: explicitSpaceId, ...rest } = parsed.data;

  // A task under a Sprint always inherits that Sprint's Space, so a task
  // can't end up visible outside the space its sprint belongs to.
  let spaceId = explicitSpaceId ?? null;
  if (sprintId) {
    const sprint = await prisma.sprint.findUnique({ where: { id: sprintId } });
    if (!sprint) return res.status(400).json({ error: "Sprint not found" });
    spaceId = sprint.spaceId;
  }

  if (!(await canAccessSpace(req, spaceId))) {
    return res.status(403).json({ error: "Not a member of this space" });
  }

  const task = await prisma.task.create({
    data: { ...rest, sprintId, spaceId, createdById: actorId },
  });

  await publishActivity({
    actorId,
    action: "TASK_CREATED",
    entityType: "Task",
    entityId: task.id,
    metadata: { title: task.title },
  });

  return res.status(201).json(task);
}

export async function listTasks(req: AuthedRequest, res: Response) {
  const parsed = listQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const isAdmin = req.user!.role === "ADMIN";

  // Visible tasks: unscoped (spaceId null, legacy/global) OR in a space
  // the user belongs to. Admins see everything.
  const spaceFilter = isAdmin
    ? {}
    : { OR: [{ spaceId: null }, { space: { members: { some: { userId: req.user!.userId } } } }] };

  const tasks = await prisma.task.findMany({
    where: { ...parsed.data, ...spaceFilter },
    orderBy: { createdAt: "desc" },
  });

  return res.json(tasks);
}

export async function getTask(req: AuthedRequest, res: Response) {
  const task = await prisma.task.findUnique({
    where: { id: req.params.id },
    include: { comments: { orderBy: { createdAt: "asc" } } },
  });

  if (!task) {
    return res.status(404).json({ error: "Task not found" });
  }
  if (!(await canAccessSpace(req, task.spaceId))) {
    return res.status(403).json({ error: "Not a member of this space" });
  }

  return res.json(task);
}

export async function updateTask(req: AuthedRequest, res: Response) {
  const parsed = updateTaskSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const actorId = req.user!.userId;

  const existing = await prisma.task.findUnique({ where: { id: req.params.id } });
  if (!existing) {
    return res.status(404).json({ error: "Task not found" });
  }
  if (!(await canAccessSpace(req, existing.spaceId))) {
    return res.status(403).json({ error: "Not a member of this space" });
  }

  // Moving a task to a different sprint re-inherits that sprint's space.
  let spaceId = existing.spaceId;
  if (parsed.data.sprintId !== undefined) {
    if (parsed.data.sprintId === null) {
      spaceId = null;
    } else {
      const sprint = await prisma.sprint.findUnique({ where: { id: parsed.data.sprintId } });
      if (!sprint) return res.status(400).json({ error: "Sprint not found" });
      if (!(await canAccessSpace(req, sprint.spaceId))) {
        return res.status(403).json({ error: "Not a member of that sprint's space" });
      }
      spaceId = sprint.spaceId;
    }
  }

  const task = await prisma.task.update({
    where: { id: req.params.id },
    data: { ...parsed.data, spaceId },
  });

  // Emit a specific event when status changes, since that's the
  // highest-signal activity for a PM tool's audit log.
  if (parsed.data.status && parsed.data.status !== existing.status) {
    await publishActivity({
      actorId,
      action: "TASK_STATUS_CHANGED",
      entityType: "Task",
      entityId: task.id,
      metadata: { from: existing.status, to: task.status },
    });
  }

  if (parsed.data.assigneeId !== undefined && parsed.data.assigneeId !== existing.assigneeId) {
    await publishActivity({
      actorId,
      action: "TASK_ASSIGNED",
      entityType: "Task",
      entityId: task.id,
      metadata: { assigneeId: task.assigneeId },
    });
  }

  return res.json(task);
}

export async function deleteTask(req: AuthedRequest, res: Response) {
  const existing = await prisma.task.findUnique({ where: { id: req.params.id } });
  if (!existing) {
    return res.status(404).json({ error: "Task not found" });
  }
  if (!(await canAccessSpace(req, existing.spaceId))) {
    return res.status(403).json({ error: "Not a member of this space" });
  }

  await prisma.task.delete({ where: { id: req.params.id } });
  return res.status(204).send();
}

const addCommentSchema = z.object({
  body: z.string().min(1),
});

export async function addComment(req: AuthedRequest, res: Response) {
  const parsed = addCommentSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const actorId = req.user!.userId;

  const task = await prisma.task.findUnique({ where: { id: req.params.id } });
  if (!task) {
    return res.status(404).json({ error: "Task not found" });
  }
  if (!(await canAccessSpace(req, task.spaceId))) {
    return res.status(403).json({ error: "Not a member of this space" });
  }

  const comment = await prisma.comment.create({
    data: { taskId: task.id, authorId: actorId, body: parsed.data.body },
  });

  await publishActivity({
    actorId,
    action: "COMMENT_ADDED",
    entityType: "Comment",
    entityId: comment.id,
    metadata: { taskId: task.id },
  });

  return res.status(201).json(comment);
}

export async function deleteComment(req: AuthedRequest, res: Response) {
  const comment = await prisma.comment.findUnique({ where: { id: req.params.commentId } });
  if (!comment || comment.taskId !== req.params.id) {
    return res.status(404).json({ error: "Comment not found" });
  }

  await prisma.comment.delete({ where: { id: comment.id } });
  return res.status(204).send();
}
