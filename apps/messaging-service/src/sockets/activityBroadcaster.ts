import type { Server } from "socket.io";
import Redis from "ioredis";
import { ACTIVITY_EVENTS_CHANNEL } from "@pmtool/shared-types";

/**
 * messaging-service is already the one persistent real-time connection
 * the frontend holds open, so rather than have the frontend open a
 * second socket connection to tracking-service, we re-broadcast activity
 * events (originally published by auth/task/messaging-service for
 * tracking-service's audit log) here too, as "activity:new".
 *
 * This uses its own dedicated Redis connection — separate from the
 * pub/sub pair used by the Socket.IO Redis adapter — since mixing this
 * app-level subscription onto that adapter's connection risks
 * interfering with its internal channels.
 */
export function startActivityBroadcaster(io: Server, redisUrl: string): void {
  const subscriber = new Redis(redisUrl);

  subscriber.subscribe(ACTIVITY_EVENTS_CHANNEL, (err) => {
    if (err) {
      console.error("messaging-service failed to subscribe to activity-events", err);
      return;
    }
    console.log(`messaging-service subscribed to "${ACTIVITY_EVENTS_CHANNEL}" for live notifications`);
  });

  subscriber.on("message", (_channel, message) => {
    try {
      const event = JSON.parse(message);
      io.emit("activity:new", event);
    } catch (err) {
      console.error("messaging-service: received malformed activity event", message, err);
    }
  });
}
