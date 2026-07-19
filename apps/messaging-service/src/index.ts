import "dotenv/config";
import { createServer } from "http";
import express from "express";
import cors from "cors";
import { Server } from "socket.io";
import { createAdapter } from "@socket.io/redis-adapter";
import Redis from "ioredis";
import { channelRouter } from "./routes/channel.routes";
import { registerChatHandlers } from "./sockets/chat.socket";
import { startActivityBroadcaster } from "./sockets/activityBroadcaster";
import { setIO } from "./lib/ioRegistry";

const app = express();
app.use(cors());
app.use(express.json());

app.get("/health", (_req, res) => res.json({ status: "ok", service: "messaging-service" }));
app.use("/channels", channelRouter);

// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
});

const httpServer = createServer(app);

const io = new Server(httpServer, {
  cors: { origin: "*" }, // tighten this to your actual frontend origin in production
});

// Redis adapter: required the moment this service runs as more than one
// instance, since a message sent via instance A needs to reach a client
// connected to instance B. Cheap to set up now, painful to retrofit later.
const REDIS_URL = process.env.REDIS_URL || "redis://localhost:6379";
const pubClient = new Redis(REDIS_URL);
const subClient = pubClient.duplicate();
io.adapter(createAdapter(pubClient, subClient));
setIO(io);

registerChatHandlers(io);
startActivityBroadcaster(io, REDIS_URL);

const PORT = process.env.PORT ? Number(process.env.PORT) : 4003;
httpServer.listen(PORT, () => {
  console.log(`messaging-service listening on port ${PORT}`);
});
