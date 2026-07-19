import "dotenv/config";
import express from "express";
import cors from "cors";
import { activityRouter } from "./routes/activity.routes";
import { startActivitySubscriber } from "./subscribers/activity.subscriber";

const app = express();
app.use(cors());
app.use(express.json());

app.get("/health", (_req, res) => res.json({ status: "ok", service: "tracking-service" }));
app.use("/activity", activityRouter);

// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
});

// The subscriber runs in the same process as the API here, which is fine
// at this scale. If read traffic and event volume ever need to scale
// independently, split this into two processes (a pure consumer + a pure
// API) sharing the same database.
startActivitySubscriber();

const PORT = process.env.PORT ? Number(process.env.PORT) : 4004;
app.listen(PORT, () => {
  console.log(`tracking-service listening on port ${PORT}`);
});
