import Redis from "ioredis";
import {
  ACTIVITY_EVENTS_CHANNEL,
  type ActivityAction,
  type ActivityEntityType,
  type ActivityEvent,
} from "@pmtool/shared-types";

let publisher: Redis | null = null;

function getPublisher(): Redis {
  if (!publisher) {
    publisher = new Redis(process.env.REDIS_URL || "redis://localhost:6379");
  }
  return publisher;
}

interface PublishActivityInput {
  actorId: string;
  action: ActivityAction;
  entityType: ActivityEntityType;
  entityId: string;
  metadata?: Record<string, unknown>;
}

/**
 * Fire-and-forget publish to the shared activity-events channel.
 * Every service that mutates data should call this after a successful write.
 * Tracking Service is the only subscriber. This never throws to the caller —
 * an activity log failure should not break the primary operation.
 */
export async function publishActivity(input: PublishActivityInput): Promise<void> {
  const event: ActivityEvent = {
    ...input,
    timestamp: new Date().toISOString(),
  };
  try {
    await getPublisher().publish(ACTIVITY_EVENTS_CHANNEL, JSON.stringify(event));
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error("Failed to publish activity event", err);
  }
}
