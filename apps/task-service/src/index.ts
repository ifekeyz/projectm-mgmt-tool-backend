import "dotenv/config";
import express from "express";
import cors from "cors";
import { taskRouter } from "./routes/task.routes";
import { sprintRouter } from "./routes/sprint.routes";
import { spaceRouter } from "./routes/space.routes";

const app = express();

app.use(cors());
app.use(express.json());

app.get("/health", (_req, res) => res.json({ status: "ok", service: "task-service" }));

app.use("/tasks", taskRouter);
app.use("/sprints", sprintRouter);
app.use("/spaces", spaceRouter);

// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
});

const PORT = process.env.PORT ? Number(process.env.PORT) : 4002;
app.listen(PORT, () => {
  console.log(`task-service listening on port ${PORT}`);
});
