import type { Response } from "express";
import { z } from "zod";
import { publishActivity } from "@pmtool/shared-utils";
import { prisma } from "../lib/prisma";
import { getIO } from "../lib/ioRegistry";
import { joinRoomForUser } from "../sockets/connectionRegistry";
import type { AuthedRequest } from "../middleware/requireAuth";

function channelRoom(channelId: string): string {
  return `channel:${channelId}`;
}

const createChannelSchema = z.object({
  name: z.string().min(1),
  isPrivate: z.boolean().optional(),
  memberIds: z.array(z.string().uuid()).optional(),
});

export async function createChannel(req: AuthedRequest, res: Response) {
  const parsed = createChannelSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const actorId = req.user!.userId;
  const { name, isPrivate, memberIds = [] } = parsed.data;

  // Creator is always a member, plus anyone else explicitly invited.
  const uniqueMemberIds = Array.from(new Set([actorId, ...memberIds]));

  const channel = await prisma.channel.create({
    data: {
      name,
      isPrivate: isPrivate ?? false,
      createdById: actorId,
      members: {
        create: uniqueMemberIds.map((userId) => ({ userId })),
      },
    },
    include: { members: true },
  });

  await publishActivity({
    actorId,
    action: "CHANNEL_CREATED",
    entityType: "Channel",
    entityId: channel.id,
    metadata: { name: channel.name },
  });

  // If any of these members are already connected (this is exactly the
  // DM case — the other person may well be online already), get their
  // live socket into the room now. Without this, they'd only join at
  // their next reconnect, silently missing messages/call rings for a
  // channel that didn't exist yet when they connected.
  const io = getIO();
  for (const userId of uniqueMemberIds) {
    joinRoomForUser(io, userId, channelRoom(channel.id));
  }

  return res.status(201).json(channel);
}

// Channels the current user belongs to.
export async function listMyChannels(req: AuthedRequest, res: Response) {
  const userId = req.user!.userId;

  const channels = await prisma.channel.findMany({
    where: { members: { some: { userId } } },
    orderBy: { updatedAt: "desc" },
    include: { members: true },
  });

  return res.json(channels);
}

export async function getChannel(req: AuthedRequest, res: Response) {
  const channel = await prisma.channel.findUnique({
    where: { id: req.params.id },
    include: { members: true },
  });

  if (!channel) {
    return res.status(404).json({ error: "Channel not found" });
  }

  const isMember = channel.members.some((m: { userId: string }) => m.userId === req.user!.userId);
  if (!isMember) {
    return res.status(403).json({ error: "Not a member of this channel" });
  }

  return res.json(channel);
}

const addMemberSchema = z.object({
  userId: z.string().uuid(),
});

export async function addMember(req: AuthedRequest, res: Response) {
  const parsed = addMemberSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const channel = await prisma.channel.findUnique({
    where: { id: req.params.id },
    include: { members: true },
  });
  if (!channel) {
    return res.status(404).json({ error: "Channel not found" });
  }

  const requesterIsMember = channel.members.some((m: { userId: string }) => m.userId === req.user!.userId);
  if (!requesterIsMember) {
    return res.status(403).json({ error: "Not a member of this channel" });
  }

  const member = await prisma.channelMember.upsert({
    where: { channelId_userId: { channelId: channel.id, userId: parsed.data.userId } },
    update: {},
    create: { channelId: channel.id, userId: parsed.data.userId },
  });

  joinRoomForUser(getIO(), parsed.data.userId, channelRoom(channel.id));

  return res.status(201).json(member);
}

export async function removeMember(req: AuthedRequest, res: Response) {
  const { id: channelId, userId } = req.params;

  const membership = await prisma.channelMember.findUnique({
    where: { channelId_userId: { channelId, userId } },
  });
  if (!membership) {
    return res.status(404).json({ error: "Membership not found" });
  }

  await prisma.channelMember.delete({ where: { id: membership.id } });
  return res.status(204).send();
}
