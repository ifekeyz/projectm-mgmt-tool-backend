import type { Server } from "socket.io";

const userSockets = new Map<string, Set<string>>();

export function registerSocket(userId: string, socketId: string): void {
  if (!userSockets.has(userId)) userSockets.set(userId, new Set());
  userSockets.get(userId)!.add(socketId);
}

export function unregisterSocket(userId: string, socketId: string): void {
  userSockets.get(userId)?.delete(socketId);
}

/**
 * Called from REST endpoints (create channel, add member) right after a
 * membership row is written. Without this, a user who was already
 * connected before the channel/DM existed would never join that room —
 * their socket only auto-joins rooms that existed at connect time — so
 * they'd silently miss messages and call rings for anything created
 * during their session, until they happened to reconnect.
 */
export function joinRoomForUser(io: Server, userId: string, room: string): void {
  const socketIds = userSockets.get(userId);
  if (!socketIds) return;
  for (const socketId of socketIds) {
    io.sockets.sockets.get(socketId)?.join(room);
  }
}
