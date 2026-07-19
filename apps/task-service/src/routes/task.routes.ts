import { Router } from "express";
import { requireAuth } from "../middleware/requireAuth";
import {
  createTask,
  listTasks,
  getTask,
  updateTask,
  deleteTask,
  addComment,
  deleteComment,
} from "../controllers/task.controller";

export const taskRouter = Router();

taskRouter.use(requireAuth);

taskRouter.post("/", createTask);
taskRouter.get("/", listTasks);
taskRouter.get("/:id", getTask);
taskRouter.patch("/:id", updateTask);
taskRouter.delete("/:id", deleteTask);

taskRouter.post("/:id/comments", addComment);
taskRouter.delete("/:id/comments/:commentId", deleteComment);
