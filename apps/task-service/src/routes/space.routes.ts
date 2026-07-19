import { Router } from "express";
import { requireAuth } from "../middleware/requireAuth";
import {
  createSpace,
  listSpaces,
  getSpace,
  addSpaceMember,
  removeSpaceMember,
} from "../controllers/space.controller";

export const spaceRouter = Router();

spaceRouter.use(requireAuth);

spaceRouter.post("/", createSpace); // admin-only, enforced in controller
spaceRouter.get("/", listSpaces);
spaceRouter.get("/:id", getSpace);
spaceRouter.post("/:id/members", addSpaceMember); // admin-only
spaceRouter.delete("/:id/members/:userId", removeSpaceMember); // admin-only
