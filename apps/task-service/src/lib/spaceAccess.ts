import type { Response } from "express";
import { prisma } from "../lib/prisma";
import type { AuthedRequest } from "../middleware/requireAuth";

/**
 * Returns true if the user is an ADMIN (per their JWT role claim) or is a
 * member of the given space. Sprints/Tasks with spaceId === null are
 * legacy/unscoped and visible to everyone — this check only applies once
 * a spaceId is actually set.
 */
export async function canAccessSpace(req: AuthedRequest, spaceId: string | null): Promise<boolean> {
  if (!spaceId) return true; // unscoped — visible to all
  if (req.user!.role === "ADMIN") return true;
  const membership = await prisma.spaceMember.findUnique({
    where: { spaceId_userId: { spaceId, userId: req.user!.userId } },
  });
  return !!membership;
}

export function requireAdmin(req: AuthedRequest, res: Response): boolean {
  if (req.user!.role !== "ADMIN") {
    res.status(403).json({ error: "Only workspace admins can do this" });
    return false;
  }
  return true;
}
