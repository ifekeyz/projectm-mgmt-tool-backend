import { Router } from "express";
import { requireAuth } from "../middleware/requireAuth";
import {
  createSprint,
  listSprints,
  getSprint,
  updateSprint,
  getSprintBurndown,
} from "../controllers/sprint.controller";

export const sprintRouter = Router();

sprintRouter.use(requireAuth);

sprintRouter.post("/", createSprint);
sprintRouter.get("/", listSprints);
sprintRouter.get("/:id", getSprint);
sprintRouter.patch("/:id", updateSprint);
sprintRouter.get("/:id/burndown", getSprintBurndown);
