import { Router } from "express";
import { requireAuth } from "../middleware/requireAuth";
import {
  createChannel,
  listMyChannels,
  getChannel,
  addMember,
  removeMember,
} from "../controllers/channel.controller";
import { listMessages } from "../controllers/message.controller";

export const channelRouter = Router();

channelRouter.use(requireAuth);

channelRouter.post("/", createChannel);
channelRouter.get("/", listMyChannels);
channelRouter.get("/:id", getChannel);
channelRouter.post("/:id/members", addMember);
channelRouter.delete("/:id/members/:userId", removeMember);
channelRouter.get("/:id/messages", listMessages);
