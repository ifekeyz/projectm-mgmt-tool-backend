import type { Server, Socket } from "socket.io";
import { verifyAccessToken, publishActivity } from "@pmtool/shared-utils";
import type { JwtPayload } from "@pmtool/shared-types";
import { prisma } from "../lib/prisma";
import { registerSocket, unregisterSocket } from "./connectionRegistry";

interface AuthedSocket extends Socket {
  user?: JwtPayload;
}

/**
 * Socket.IO auth middleware: verifies the JWT from the handshake, same
 * verifyAccessToken used by the REST requireAuth middleware. Rejects the
 * connection outright if the token is missing/invalid — no anonymous
 * sockets.
 */
function socketAuth(socket: AuthedSocket, next: (err?: Error) => void) {
  const token = socket.handshake.auth?.token as string | undefined;
  if (!token) {
    return next(new Error("Missing auth token"));
  }
  try {
    socket.user = verifyAccessToken(token);
    return next();
  } catch {
    return next(new Error("Invalid or expired token"));
  }
}

function channelRoom(channelId: string): string {
  return `channel:${channelId}`;
}

export function registerChatHandlers(io: Server) {
  io.use(socketAuth);

  io.on("connection", async (socket: AuthedSocket) => {
    const userId = socket.user!.userId;
    registerSocket(userId, socket.id);
    socket.on("disconnect", () => unregisterSocket(userId, socket.id));

    // Auto-join every channel this user belongs to, not just the one
    // they currently have open. This is what makes background
    // notifications possible — without it, a user only receives
    // "message:new" for whichever single channel's ChatView happens to
    // be mounted, since that's the only room they'd otherwise be in.
    const memberships = await prisma.channelMember.findMany({ where: { userId } });
    for (const m of memberships) {
      socket.join(channelRoom(m.channelId));
    }

    // Client asks to join a channel's room. Still needed even with the
    // auto-join above — covers channels created/joined after this socket
    // connected, without requiring a full reconnect.
    socket.on("channel:join", async (channelId: string, ack?: (ok: boolean, error?: string) => void) => {
      const membership = await prisma.channelMember.findUnique({
        where: { channelId_userId: { channelId, userId } },
      });
      if (!membership) {
        return ack?.(false, "Not a member of this channel");
      }
      socket.join(channelRoom(channelId));
      return ack?.(true);
    });

    socket.on("channel:leave", (channelId: string) => {
      socket.leave(channelRoom(channelId));
    });

    // Real-time message send. REST is only used for history/backfill —
    // new messages are created and broadcast here.
    socket.on(
      "message:send",
      async (
        payload: { channelId: string; body: string },
        ack?: (ok: boolean, data?: unknown, error?: string) => void,
      ) => {
        const { channelId, body } = payload ?? {};
        if (!channelId || !body?.trim()) {
          return ack?.(false, undefined, "channelId and non-empty body are required");
        }

        const membership = await prisma.channelMember.findUnique({
          where: { channelId_userId: { channelId, userId } },
        });
        if (!membership) {
          return ack?.(false, undefined, "Not a member of this channel");
        }

        const message = await prisma.message.create({
          data: { channelId, senderId: userId, body: body.trim() },
        });

        // Broadcast to everyone in the room, including the sender, so
        // every connected client (including other tabs/devices of the
        // sender) renders from the same source of truth.
        io.to(channelRoom(channelId)).emit("message:new", message);

        await publishActivity({
          actorId: userId,
          action: "MESSAGE_SENT",
          entityType: "Message",
          entityId: message.id,
          metadata: { channelId },
        });

        return ack?.(true, message);
      },
    );

    // --- Call signaling ("ring") ---
    // This never touches Jitsi directly — it just tells the other
    // channel members "someone wants to call you." The frontend decides
    // the actual Jitsi room name (deterministic from channelId) and
    // opens it once the call is accepted/joined.
    socket.on("call:ring", async (payload: { channelId: string }, ack?: (ok: boolean, error?: string) => void) => {
      const { channelId } = payload ?? {};
      if (!channelId) return ack?.(false, "channelId is required");

      const membership = await prisma.channelMember.findUnique({
        where: { channelId_userId: { channelId, userId } },
      });
      if (!membership) return ack?.(false, "Not a member of this channel");

      // Broadcast to everyone else in the room — excludes the caller's
      // own socket via socket.to() rather than io.to().
      socket.to(channelRoom(channelId)).emit("call:incoming", { channelId, callerId: userId });
      return ack?.(true);
    });

    socket.on("call:decline", (payload: { channelId: string }) => {
      const { channelId } = payload ?? {};
      if (!channelId) return;
      socket.to(channelRoom(channelId)).emit("call:declined", { channelId, byUserId: userId });
    });
  });
}
