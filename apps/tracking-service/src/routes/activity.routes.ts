import { Router } from "express";
import { requireAuth } from "../middleware/requireAuth";
import { listActivity } from "../controllers/activity.controller";

export const activityRouter = Router();

activityRouter.use(requireAuth);

// Intentionally GET-only. Writes to ActivityLog happen exclusively via
// the Redis subscriber (see subscribers/activity.subscriber.ts).
activityRouter.get("/", listActivity);
