# Project Management Tool — Backend

Microservice backend: Node + TypeScript + Prisma + Postgres, pnpm workspace monorepo.

## Fixes baked into these defaults (don't need to be redone)

If you've been through local setup trouble before, these are now fixed
directly in the shipped files — not just documented as something to
apply yourself:

- **`.env.example` files use `localhost`, not `postgres`/`redis`.** These
  files are for commands you run on your own machine (`prisma migrate dev`,
  `pnpm dev` outside Docker) — they need `localhost` to reach Postgres/Redis
  via the ports Docker exposes to your host. `docker-compose.yml` is
  different: its own `environment:` blocks (for the containers themselves)
  correctly use `postgres`/`redis` as hostnames, since that's Docker's
  internal network. Mixing these two up (or copy-pasting one style into
  the other) is the single most common setup error with this repo.
- **All four `Dockerfile`s install OpenSSL** (`apk add --no-cache openssl`)
  and all four `schema.prisma` files declare `binaryTargets` including
  `linux-musl-arm64-openssl-3.0.x` / `linux-musl-openssl-3.0.x`. Without
  both of these, Prisma's query engine fails at runtime inside the
  `node:20-alpine` containers with `Error loading shared library
  libssl.so.1.1` — Alpine ships OpenSSL 3.0, and Prisma's engine
  auto-detection doesn't reliably find it otherwise.
- **`shared-types` and `shared-utils` actually compile to `dist/`** (real
  `build` scripts, `main`/`types` pointing at `dist/index.js`/`.d.ts`, not
  at `src/index.ts`). Pointing package `main` at raw TypeScript source
  works fine in local dev (`tsx` executes `.ts` directly) but breaks
  inside a built Docker image, which runs plain compiled JS — `require()`
  on a `.ts` file with an extensionless import throws
  `ERR_MODULE_NOT_FOUND`.

## Structure

```
apps/
  auth-service/         <- built: users, JWT, refresh tokens
  task-service/         <- built: tasks, comments, sprints
  messaging-service/    <- built: channels, messages, websockets
  tracking-service/     <- built: activity log, event consumer
packages/
  shared-types/         <- cross-service TS contracts (JwtPayload, ActivityEvent, etc.)
  shared-utils/         <- JWT sign/verify, activity event publisher
docker/
  init-schemas.sql      <- creates one Postgres schema per service on first boot
docker-compose.yml
```

## Architecture decisions (recap)

- **One Postgres instance, one schema per service** (`auth`, `tasks`, `messaging`, `tracking`) — logical isolation without the operational cost of separate databases.
- **JWT auth (HS256, shared secret)** — Auth Service issues tokens; every other service verifies them locally via `@pmtool/shared-utils`, no network call per request.
- **Refresh tokens in Redis** — TTL-based auto-expiry, rotated on every refresh.
- **Redis Pub/Sub for activity events** — services publish, only Tracking Service subscribes. Fire-and-forget for now; upgrade path is Redis Streams if durability becomes a real requirement.

## Local development

### Quickest path — one command

```bash
pnpm setup
```
This installs dependencies, copies all four `.env.example` files (only if they don't already exist — safe to re-run), starts Docker in the background, waits for Postgres to be reachable, then runs migrations for all four services. When it finishes, everything is up and ready.

**One manual step this can't do for you:** open the four `apps/*/service/.env` files and make sure `JWT_SECRET` is the same value in all of them (any long random string). The copied defaults are identical placeholders, so this is usually already true unless you've edited one before.

Check everything's actually up:
```bash
pnpm health
```

Other convenience scripts (all run from the repo root):

| Script | What it does |
|---|---|
| `pnpm docker:up` | `docker compose up --build`, attached (see logs directly) |
| `pnpm docker:up:d` | same, but detached (background) |
| `pnpm docker:down` | stop containers |
| `pnpm docker:reset` | stop containers **and delete the database volume** — use for a totally clean slate |
| `pnpm docker:logs` | tail logs from all running containers |
| `pnpm env:copy` | copy all four `.env.example` → `.env` (won't overwrite existing ones) |
| `pnpm prisma:generate` | regenerate Prisma clients for all four services |
| `pnpm prisma:migrate` | run migrations for all four services |
| `pnpm health` | curl all four services' `/health` endpoints |

### Manual step-by-step (what `pnpm setup` does under the hood)

#### 1. Install dependencies (from repo root)
```bash
pnpm install
```

#### 2. Copy env files
```bash
cp apps/auth-service/.env.example apps/auth-service/.env
cp apps/task-service/.env.example apps/task-service/.env
cp apps/messaging-service/.env.example apps/messaging-service/.env
cp apps/tracking-service/.env.example apps/tracking-service/.env
```
Edit `JWT_SECRET` in all four to the **same** long random string — every
service verifies tokens with this shared secret, so it must match across
all `.env` files.

#### 3. Run everything with Docker
```bash
docker compose up --build
```
This starts Postgres, Redis, and all four services. First boot creates
the `auth` / `tasks` / `messaging` / `tracking` schemas automatically.

#### 4. Run Prisma migrations
```bash
cd apps/auth-service && pnpm prisma:migrate && cd -
cd apps/task-service && pnpm prisma:migrate && cd -
cd apps/messaging-service && pnpm prisma:migrate && cd -
cd apps/tracking-service && pnpm prisma:migrate && cd -
```

#### 5. Try it
```bash
# Register + grab an access token
curl -X POST http://localhost:4001/auth/register \
  -H "Content-Type: application/json" \
  -d '{"email":"you@company.com","password":"password123","name":"You"}'

# Create a task (replace TOKEN with the accessToken from above)
curl -X POST http://localhost:4002/tasks \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer TOKEN" \
  -d '{"title":"Set up staging environment","priority":"HIGH"}'
```

## Running without Docker (pure local dev)

```bash
# terminal 1 — infra only
docker compose up postgres redis

# terminal 2 — auth-service in watch mode
cd apps/auth-service && pnpm dev

# terminal 3 — task-service in watch mode
cd apps/task-service && pnpm dev

# terminal 4 — messaging-service in watch mode
cd apps/messaging-service && pnpm dev

# terminal 5 — tracking-service in watch mode
cd apps/tracking-service && pnpm dev
```

## Auth Service endpoints

```
POST /auth/register
POST /auth/login
POST /auth/refresh
POST /auth/logout
GET  /auth/me
GET  /auth/users     list all workspace users (id, name, email, role) — added
                      specifically for the frontend's Teams directory, task
                      assignee dropdown, and @mention picker. No migration
                      needed, just pull the updated code and restart.
```

## Task Service endpoints

```
POST   /tasks                        create task
GET    /tasks                        list (filter by ?status=&assigneeId=&sprintId=)
GET    /tasks/:id                    get task + comments
PATCH  /tasks/:id                    update (status, priority, assignee, sprint...)
DELETE /tasks/:id

POST   /tasks/:id/comments           add comment
DELETE /tasks/:id/comments/:commentId

POST   /sprints                      create sprint
GET    /sprints                      list sprints
GET    /sprints/:id                  sprint + its tasks
PATCH  /sprints/:id                  update (status, dates, goal...)
GET    /sprints/:id/burndown         current done/remaining task counts
```

All Task/Sprint routes require `Authorization: Bearer <accessToken>`.

## Messaging Service — REST endpoints

```
POST   /channels                          create channel (creator auto-joins; optional memberIds)
GET    /channels                          channels the current user belongs to
GET    /channels/:id                      channel details + members
POST   /channels/:id/members              add a member
DELETE /channels/:id/members/:userId      remove a member
GET    /channels/:id/messages             paginated history (?before=<ISO date>&limit=)
```

All routes require `Authorization: Bearer <accessToken>`.

## Messaging Service — WebSocket protocol

Real-time delivery happens over Socket.IO, not REST. REST above is only
for channel management and loading history/backfill.

**Connecting** — pass the access token in the handshake, not as a query param:
```js
import { io } from "socket.io-client";
const socket = io("http://localhost:4003", { auth: { token: accessToken } });
```

**Events:**
```
client -> server: "channel:join"   (channelId)               ack(ok, error?)
client -> server: "channel:leave"  (channelId)
client -> server: "message:send"   ({ channelId, body })      ack(ok, message, error?)
server -> client: "message:new"    (message)   — broadcast to everyone in the channel's room
```

The server verifies channel membership before allowing a join or a send —
a socket can't listen in on or post to a channel it isn't a member of.

Scaling note: this uses the Socket.IO Redis adapter from day one, so
running multiple instances of messaging-service behind a load balancer
works correctly out of the box — a message sent via one instance still
reaches clients connected to another.

## Tracking Service

Read-only from the outside — no public write endpoints at all. It only
subscribes to the `activity-events` Redis channel (already being published
to by auth-service, task-service, and messaging-service on every mutation)
and writes to `ActivityLog`.

```
GET /activity?entityType=Task&entityId=<uuid>    activity for a specific task
GET /activity?actorId=<uuid>                     everything a specific user did
GET /activity?action=TASK_STATUS_CHANGED         filter by action type
GET /activity?before=<ISO date>&limit=50         pagination
```

Requires `Authorization: Bearer <accessToken>`, same as every other service.

**Reliability note:** the Redis Pub/Sub used here is fire-and-forget — if
tracking-service is down when an event fires, that event is lost with no
replay. Fine for an internal tool at this stage. If that gap ever matters,
switch the channel to Redis Streams (persisted, consumer-group semantics)
without touching the publishing side at all.

## Backend status: all four services built

Auth, Task (+ Sprints + Comments), Messaging (+ WebSockets), and Tracking
are all running, dockerized, and wired together via `docker-compose.yml`.
Every service verifies JWTs locally, writes to its own Postgres schema,
and publishes/consumes activity events over Redis Pub/Sub.

## Team Spaces (admin-scoped Sprints/Tasks)

Added to task-service. A **Space** is an admin-created container — only
`ADMIN`-role users can create one or manage its membership (enforced via
the JWT's `role` claim, no extra lookup needed). Sprints and Tasks each
have an optional `spaceId`:
- `spaceId: null` → unscoped, visible to everyone (this is what all
  existing data looks like — nothing breaks)
- `spaceId: <id>` → only visible to that Space's members, or any Admin

A Task created under a Sprint automatically inherits that Sprint's
`spaceId`, so a task can't end up visible outside its sprint's space.

```
POST   /spaces                       admin-only
GET    /spaces                       admin sees all, members see their own
GET    /spaces/:id
POST   /spaces/:id/members           admin-only
DELETE /spaces/:id/members/:userId   admin-only
```

**Migration needed** — this changes task-service's schema (new `Space`/
`SpaceMember` tables, `spaceId` columns on `Sprint`/`Task`). Run:
```bash
cd apps/task-service && pnpm prisma:migrate
```

## Real-time notifications (messaging-service)

Two additions, both in messaging-service since it's the one persistent
socket connection the frontend holds open:

1. **Auto-join all channel rooms on connect.** Previously a socket only
   joined a channel's room when that channel's `ChatView` was mounted —
   meaning `message:new` only reached you for whichever single channel
   you had open. Now, on connect, the socket queries all of the user's
   `ChannelMember` rows and joins every one of those rooms immediately,
   so background notifications work for any channel, not just the open one.
2. **Activity broadcaster** (`sockets/activityBroadcaster.ts`) — subscribes
   to the same `activity-events` Redis channel tracking-service already
   listens to, and re-emits each event as `activity:new` over Socket.IO.
   This means the frontend gets live task/sprint/channel activity without
   opening a second socket connection to tracking-service.

## Call signaling ("ring")

Also in messaging-service's socket handlers: `call:ring` broadcasts
`call:incoming` to everyone else in a channel's room; `call:decline`
broadcasts `call:declined`. Neither of these talks to Jitsi — they're
pure signaling. The frontend derives a deterministic Jitsi room name from
the channel id and opens it against whichever Jitsi domain is configured
(see below) — the backend never needs to know about Jitsi at all.

## Self-hosted Jitsi Meet

Video calling now runs against a **self-hosted** Jitsi instance
(`jitsi-prosody`, `jitsi-jicofo`, `jitsi-jvb`, `jitsi-web` in
`docker-compose.yml`), not the public `meet.jit.si`. This was a deliberate
switch after hitting two real limitations of the public server when
embedded in-app:
1. Embedded calls against `meet.jit.si` **auto-disconnect after 5 minutes**
   — a hard policy for their free public server, not a bug.
2. Anonymous rooms on the public server show a **"waiting for a moderator
   to log in"** screen before the call actually starts.

Self-hosting removes both, since you fully control the instance —
`ENABLE_AUTH=0` means anyone who joins is immediately a full participant,
no login of any kind, no waiting.

### One-time setup

```bash
cp docker/jitsi.env.example docker/jitsi.env
pnpm jitsi:secrets   # generates the three required secrets automatically
docker compose up -d jitsi-prosody jitsi-jicofo jitsi-jvb jitsi-web
```
(`pnpm setup` does all of this for you already, if you're running that.)

Verify it's up:
```bash
curl -I http://localhost:8000   # should return 200
```
Then in the app, click **Call** in any channel/DM — it should open an
embedded Jitsi call with no login prompt and no 5-minute cutoff.

### The one thing you may need to change: `JVB_ADVERTISE_IPS`

The default (`127.0.0.1`) only works when everyone connecting is on the
**same machine** as the Docker host — fine for local dev/testing. If your
team is on different machines (even on the same LAN, and definitely if
anyone's remote), set this to an IP the JVB (video bridge) container is
actually reachable at from those other machines:
```bash
JVB_ADVERTISE_IPS=<your-actual-reachable-ip> docker compose up -d jitsi-jvb
```
Without this, signaling and the call UI will work, but audio/video won't
actually connect for anyone not on the Docker host itself — the browsers
won't be able to find the media server.

### Ports this adds

| Port | Service | Purpose |
|---|---|---|
| `8000` | jitsi-web | The call UI itself (`http://localhost:8000`) |
| `10000/udp` | jitsi-jvb | Actual audio/video media traffic — must stay open |

No changes needed to any of the other six services or their ports.

## Deploying to AWS

See **[deploy/README.md](deploy/README.md)** for the full walkthrough —
EC2 provisioning, DNS, nginx + real HTTPS certs (Jitsi gets its own
subdomain, explained there), a self-hosted GitHub Actions runner, and
the exact repo secrets/variables needed. Kept as Docker Compose end to
end, same as local dev — no rewrite to PM2 or bare Node processes.

## Next steps

- **API gateway** (optional) — a single entry point in front of all four
  services, useful once you're exposing this outside your internal network
- **Tests** — none exist yet; worth adding before this sees real usage
- **True background push** (phone notifications when the app is fully
  closed, not just backgrounded) — needs Web Push infrastructure (VAPID
  keys, a push-subscription table, a service worker push handler) that
  goes beyond what's built here; see the frontend README's PWA section.
