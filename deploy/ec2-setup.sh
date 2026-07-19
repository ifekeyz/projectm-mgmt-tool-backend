#!/usr/bin/env bash
# One-time setup for a fresh EC2 instance (tested against Ubuntu 24.04 LTS).
# Run this once, manually, the first time you SSH into a brand-new box:
#
#   scp deploy/ec2-setup.sh ubuntu@<ec2-public-ip>:~/
#   ssh ubuntu@<ec2-public-ip>
#   chmod +x ec2-setup.sh && ./ec2-setup.sh
#
# This does NOT deploy the app itself — that's what the GitHub Actions
# workflow does, on every push to main, once the self-hosted runner
# (installed separately — see deploy/README.md) is registered on this
# same box.

set -euo pipefail

echo "==> Updating system packages"
sudo apt-get update -y
sudo apt-get upgrade -y

echo "==> Installing Docker Engine + Compose plugin"
sudo apt-get install -y ca-certificates curl gnupg
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
sudo chmod a+r /etc/apt/keyrings/docker.gpg
echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu \
  $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | \
  sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt-get update -y
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

echo "==> Letting the current user run docker without sudo"
sudo usermod -aG docker "$USER"

echo "==> Installing nginx + certbot"
sudo apt-get install -y nginx certbot python3-certbot-nginx

echo "==> Installing git (needed by the GitHub Actions runner)"
sudo apt-get install -y git

echo "==> Installing Node.js 20 LTS + pnpm"
# Needed on the host itself (not just inside containers) — migrations
# run via 'pnpm prisma:migrate:deploy' directly on this box, the same
# way they run on your own Mac during local dev, not inside Docker.
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs
sudo npm install -g pnpm@9

echo "==> Opening the firewall for HTTP/HTTPS/SSH/Jitsi media (if ufw is active)"
if command -v ufw >/dev/null 2>&1; then
  sudo ufw allow OpenSSH
  sudo ufw allow 'Nginx Full'
  sudo ufw allow 10000/udp
fi

echo ""
echo "==> Done. Next steps:"
echo "1. Log out and back in (so the docker group membership takes effect), or run: newgrp docker"
echo "2. Copy deploy/nginx/*.conf to /etc/nginx/sites-available/, symlink into sites-enabled/, then run certbot for each domain — see deploy/README.md"
echo "3. Register a self-hosted GitHub Actions runner on this box — see deploy/README.md"
echo "4. Push to main and watch the deploy workflow run"
