import type { Response } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAdmin } from "../lib/spaceAccess";
import type { AuthedRequest } from "../middleware/requireAuth";

const createSpaceSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  memberIds: z.array(z.string().uuid()).optional(),
});

export async function createSpace(req: AuthedRequest, res: Response) {
  if (!requireAdmin(req, res)) return;

  const parsed = createSpaceSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const { name, description, memberIds = [] } = parsed.data;
  const creatorId = req.user!.userId;

  const uniqueMemberIds = Array.from(new Set([creatorId, ...memberIds]));

  const space = await prisma.space.create({
    data: {
      name,
      description,
      createdById: creatorId,
      members: { create: uniqueMemberIds.map((userId) => ({ userId })) },
    },
    include: { members: true },
  });

  return res.status(201).json(space);
}

/**
 * Admins see every space (they can manage all of them). Members only see
 * spaces they've been added to.
 */
export async function listSpaces(req: AuthedRequest, res: Response) {
  const isAdmin = req.user!.role === "ADMIN";

  const spaces = await prisma.space.findMany({
    where: isAdmin ? {} : { members: { some: { userId: req.user!.userId } } },
    include: { members: true },
    orderBy: { createdAt: "desc" },
  });

  return res.json(spaces);
}

export async function getSpace(req: AuthedRequest, res: Response) {
  const space = await prisma.space.findUnique({
    where: { id: req.params.id },
    include: { members: true },
  });
  if (!space) return res.status(404).json({ error: "Space not found" });

  const isMember = space.members.some((m: { userId: string }) => m.userId === req.user!.userId);
  if (req.user!.role !== "ADMIN" && !isMember) {
    return res.status(403).json({ error: "Not a member of this space" });
  }

  return res.json(space);
}

const addMemberSchema = z.object({ userId: z.string().uuid() });

export async function addSpaceMember(req: AuthedRequest, res: Response) {
  if (!requireAdmin(req, res)) return;

  const parsed = addMemberSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const space = await prisma.space.findUnique({ where: { id: req.params.id } });
  if (!space) return res.status(404).json({ error: "Space not found" });

  const member = await prisma.spaceMember.upsert({
    where: { spaceId_userId: { spaceId: space.id, userId: parsed.data.userId } },
    update: {},
    create: { spaceId: space.id, userId: parsed.data.userId },
  });

  return res.status(201).json(member);
}

export async function removeSpaceMember(req: AuthedRequest, res: Response) {
  if (!requireAdmin(req, res)) return;

  const { id: spaceId, userId } = req.params;
  const membership = await prisma.spaceMember.findUnique({
    where: { spaceId_userId: { spaceId, userId } },
  });
  if (!membership) return res.status(404).json({ error: "Membership not found" });

  await prisma.spaceMember.delete({ where: { id: membership.id } });
  return res.status(204).send();
}
