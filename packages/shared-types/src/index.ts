// ---- Auth ----
export type Role = "ADMIN" | "MEMBER";

export interface JwtPayload {
  userId: string;
  email: string;
  role: Role;
}

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: Role;
}

// ---- Activity events (published on the Redis "activity-events" channel) ----
// Every service that mutates data publishes one of these when something
// user-visible happens. Tracking Service is the only consumer.
export type ActivityAction =
  | "USER_REGISTERED"
  | "TASK_CREATED"
  | "TASK_STATUS_CHANGED"
  | "TASK_ASSIGNED"
  | "COMMENT_ADDED"
  | "SPRINT_STARTED"
  | "SPRINT_COMPLETED"
  | "CHANNEL_CREATED"
  | "MESSAGE_SENT";

export type ActivityEntityType =
  | "User"
  | "Task"
  | "Sprint"
  | "Channel"
  | "Message"
  | "Comment";

export interface ActivityEvent {
  actorId: string;
  action: ActivityAction;
  entityType: ActivityEntityType;
  entityId: string;
  metadata?: Record<string, unknown>;
  timestamp: string; // ISO string
}

export const ACTIVITY_EVENTS_CHANNEL = "activity-events";
