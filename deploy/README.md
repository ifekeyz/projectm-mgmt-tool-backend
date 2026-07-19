# Deploying to AWS

This covers taking the Docker Compose stack you've been running locally
and putting it on a real EC2 instance, with GitHub Actions redeploying
automatically on every push to `main`.

**Domains used throughout this guide** (replace if yours differ):
- `pm-tool-backend.sovereigntechltd.com` — the four API services
- `meet.sovereigntechltd.com` — Jitsi (needs its own subdomain; see
  `deploy/nginx/jitsi-meet.conf` for why)

## 1. Provision the EC2 instance

- **Instance type**: `t3.medium` (2 vCPU, 4GB RAM) is a reasonable starting
  point for this stack — 10 containers, but most of them (Postgres,
  Redis, the 4 app services) are lightweight. Jitsi's `jvb` is the one
  that's CPU-sensitive under real call load; if calls feel choppy with
  several participants, that's the first thing to size up.
- **AMI**: Ubuntu 24.04 LTS (this guide assumes it).
- **Storage**: 30GB gp3 minimum — Jitsi's images alone are a few hundred
  MB, and Docker's layer cache adds up over repeated deploys.
- **Elastic IP**: allocate one and associate it with the instance.
  Without this, a stopped/restarted instance gets a new public IP every
  time, which would silently break `JVB_ADVERTISE_IPS` (see below) until
  you noticed and updated it.
- **Security group** — inbound rules:

  | Port | Protocol | Source | Why |
  |---|---|---|---|
  | 22 | TCP | your IP only | SSH |
  | 80 | TCP | 0.0.0.0/0 | HTTP (redirects to HTTPS, and certbot's renewal challenge) |
  | 443 | TCP | 0.0.0.0/0 | HTTPS (both domains) |
  | 10000 | UDP | 0.0.0.0/0 | Jitsi call media — this is the one people forget, and calls silently won't carry audio/video without it |

  Everything else (4001-4004, 5432, 6379, 5222, etc.) stays **closed** —
  those are only reachable from the instance itself, which is exactly
  what `deploy/docker-compose.prod.yml` enforces.

## 2. DNS

Point both domains at the Elastic IP (A records):
```
pm-tool-backend.sovereigntechltd.com   A   <elastic-ip>
meet.sovereigntechltd.com              A   <elastic-ip>
```

## 3. Bootstrap the instance

```bash
scp deploy/ec2-setup.sh ubuntu@<elastic-ip>:~/
ssh ubuntu@<elastic-ip>
chmod +x ec2-setup.sh && ./ec2-setup.sh
newgrp docker   # so the docker group membership takes effect this session
```

This installs Docker, Docker Compose, nginx, certbot, git, Node.js, and pnpm.

## 4. nginx + real HTTPS certs

```bash
# Clone the repo (or the runner will do this automatically on first
# deploy — either way, you need the nginx configs on disk once to copy them)
git clone <your-repo-url> pm-tool && cd pm-tool

sudo cp deploy/nginx/pm-tool-backend.conf /etc/nginx/sites-available/
sudo cp deploy/nginx/jitsi-meet.conf /etc/nginx/sites-available/
sudo ln -s /etc/nginx/sites-available/pm-tool-backend.conf /etc/nginx/sites-enabled/
sudo ln -s /etc/nginx/sites-available/jitsi-meet.conf /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx

# Get real certs — certbot rewrites these config files in place to add
# the correct cert paths and an HTTP->HTTPS redirect
sudo certbot --nginx -d pm-tool-backend.sovereigntechltd.com
sudo certbot --nginx -d meet.sovereigntechltd.com
```
Certbot sets up auto-renewal via a systemd timer automatically — nothing
further needed there.

## 5. Register the self-hosted GitHub Actions runner

In your GitHub repo: **Settings → Actions → Runners → New self-hosted runner**.
Pick Linux, follow the exact commands it shows you (they include a
one-time registration token that expires quickly, so copy-paste them
right away rather than saving this guide's version of them). At the end,
instead of running `./run.sh` directly, install it as a service so it
survives reboots and keeps running after you disconnect:
```bash
sudo ./svc.sh install
sudo ./svc.sh start
```

## 6. Add the required GitHub repo secrets/variables

**Settings → Secrets and variables → Actions**

**Secrets** (Secrets tab):
| Name | Value |
|---|---|
| `JWT_SECRET` | any long random string — generate with `openssl rand -hex 32` |
| `JICOFO_COMPONENT_SECRET` | `openssl rand -hex 16` |
| `JICOFO_AUTH_PASSWORD` | `openssl rand -hex 16` |
| `JVB_AUTH_PASSWORD` | `openssl rand -hex 16` |

**Variables** (Variables tab — not secret, just easier to manage here):
| Name | Value |
|---|---|
| `JVB_ADVERTISE_IPS` | your Elastic IP |
| `JITSI_PUBLIC_URL` | `https://meet.sovereigntechltd.com` (optional — this is also the built-in default in the workflow if you skip it) |

## 7. Push to main

That's it — `.github/workflows/deploy.yml` runs on the self-hosted
runner (the EC2 box itself), builds and starts everything with
`deploy/docker-compose.prod.yml` layered on top of the base compose
file, runs migrations non-interactively, and health-checks all four
services before finishing.

## Updating your frontend's `.env` for production

Once this is live, your frontend's `.env` (see the frontend repo's
README) changes from four separate localhost ports to one shared HTTPS
domain with path prefixes:
```
VITE_AUTH_API_URL=https://pm-tool-backend.sovereigntechltd.com
VITE_TASK_API_URL=https://pm-tool-backend.sovereigntechltd.com
VITE_MESSAGING_API_URL=https://pm-tool-backend.sovereigntechltd.com
VITE_TRACKING_API_URL=https://pm-tool-backend.sovereigntechltd.com
VITE_JITSI_DOMAIN=meet.sovereigntechltd.com
VITE_JITSI_PROTOCOL=https
```
The path prefixes (`/auth`, `/tasks`, `/channels`, etc.) are already
baked into each service's own routes, so nginx's path-based routing
(`deploy/nginx/pm-tool-backend.conf`) sends each request to the right
container without the frontend needing to know four different hosts.

## Ongoing operations

```bash
# tail logs for any service
docker compose logs -f auth-service

# check everything's up
docker compose ps
pnpm health

# manually trigger a redeploy without a git push
# (Actions tab -> Deploy backend -> Run workflow)
```

## What's deliberately NOT automated here

- **Database backups** — `pgdata` is a Docker named volume on this one
  instance; there's no automated snapshot/backup job yet. Worth adding
  (e.g. a cron'd `pg_dump` to S3) before this holds real data you can't
  afford to lose.
- **Zero-downtime deploys** — `docker compose up -d --build` briefly
  restarts each changed service; there's a few seconds of downtime per
  deploy, not a rolling/blue-green setup. Fine for an internal tool,
  worth revisiting if that ever matters.
- **Monitoring/alerting** — nothing pages you if a service goes down
  between deploys. The health check step only catches problems *during*
  a deploy, not ongoing drift.
