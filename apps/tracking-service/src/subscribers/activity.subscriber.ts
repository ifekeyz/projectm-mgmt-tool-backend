import Redis from "ioredis";
import { ACTIVITY_EVENTS_CHANNEL, type ActivityEvent } from "@pmtool/shared-types";
import { prisma } from "../lib/prisma";

/**
 * Subscribes to the shared activity-events Redis channel and persists
 * every event to the ActivityLog table. This is the only writer to that
 * table — there are no public write endpoints on this service (see
 * routes/activity.routes.ts, which is GET-only).
 *
 * Reliability note: this is plain Redis Pub/Sub, which is fire-and-forget.
 * If this service is down when an event is published, that event is lost
 * — there's no replay. Acceptable for an internal audit log at this stage;
 * if that gap ever matters, the upgrade path is Redis Streams (persisted,
 * consumer-group semantics, supports catch-up after a restart) without
 * changing anything on the publishing side.
 */
export function startActivitySubscriber(): void {
  const subscriber = new Redis(process.env.REDIS_URL || "redis://localhost:6379");

  subscriber.subscribe(ACTIVITY_EVENTS_CHANNEL, (err) => {
    if (err) {
      console.error("Failed to subscribe to activity-events channel", err);
      return;
    }
    console.log(`Subscribed to "${ACTIVITY_EVENTS_CHANNEL}"`);
  });

  subscriber.on("message", async (_channel, message) => {
    let event: ActivityEvent;
    try {
      event = JSON.parse(message);
    } catch (err) {
      console.error("Received malformed activity event, skipping", message, err);
      return;
    }

    try {
      await prisma.activityLog.create({
        data: {
          actorId: event.actorId,
          action: event.action,
          entityType: event.entityType,
          entityId: event.entityId,
          metadata: event.metadata ?? undefined,
          createdAt: new Date(event.timestamp),
        },
      });
    } catch (err) {
      // Never crash the subscriber over one bad write — log and move on.
      console.error("Failed to persist activity event", event, err);
    }
  });
}
