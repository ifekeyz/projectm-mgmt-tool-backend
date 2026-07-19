import type { Response } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import type { AuthedRequest } from "../middleware/requireAuth";

const listMessagesQuerySchema = z.object({
  before: z.string().datetime().optional(), // cursor: ISO timestamp of oldest message already loaded
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

/**
 * Paginated message history for a channel. The real-time delivery of new
 * messages happens over the WebSocket layer (see sockets/chat.socket.ts) —
 * this REST endpoint is only for loading history (e.g. on channel open,
 * or "load older messages" / infinite scroll).
 */
export async function listMessages(req: AuthedRequest, res: Response) {
  const parsed = listMessagesQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const { before, limit = 50 } = parsed.data;
  const channelId = req.params.id;

  const channel = await prisma.channel.findUnique({
    where: { id: channelId },
    include: { members: true },
  });
  if (!channel) {
    return res.status(404).json({ error: "Channel not found" });
  }
  const isMember = channel.members.some((m: { userId: string }) => m.userId === req.user!.userId);
  if (!isMember) {
    return res.status(403).json({ error: "Not a member of this channel" });
  }

  const messages = await prisma.message.findMany({
    where: {
      channelId,
      ...(before ? { createdAt: { lt: new Date(before) } } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: limit,
  });

  // Return oldest-first for easy rendering in a chat UI.
  return res.json(messages.reverse());
}
