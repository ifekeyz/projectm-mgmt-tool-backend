import type { Response } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import type { AuthedRequest } from "../middleware/requireAuth";

const listQuerySchema = z.object({
  entityType: z.string().optional(),
  entityId: z.string().optional(),
  actorId: z.string().uuid().optional(),
  action: z.string().optional(),
  before: z.string().datetime().optional(), // cursor for pagination
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

/**
 * Read-only. This is the only route this service exposes for external
 * callers — all writes happen internally via the Redis subscriber.
 */
export async function listActivity(req: AuthedRequest, res: Response) {
  const parsed = listQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const { entityType, entityId, actorId, action, before, limit = 50 } = parsed.data;

  const logs = await prisma.activityLog.findMany({
    where: {
      ...(entityType ? { entityType } : {}),
      ...(entityId ? { entityId } : {}),
      ...(actorId ? { actorId } : {}),
      ...(action ? { action } : {}),
      ...(before ? { createdAt: { lt: new Date(before) } } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: limit,
  });

  return res.json(logs);
}
