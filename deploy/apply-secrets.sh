#!/usr/bin/env bash
# Called by .github/workflows/deploy.yml — never run this manually with
# made-up values. It expects the real secrets to already be exported as
# environment variables (the workflow sets these from GitHub Actions
# Secrets before calling this script).
#
# Safe to re-run on every deploy: only touches the specific KEY=value
# lines listed below in each file, leaving everything else (PORT,
# DATABASE_URL, REDIS_URL, the XMPP_* domain config, etc.) untouched.
# This is what makes secret rotation possible later — update the GitHub
# secret, push, and the next deploy picks it up automatically.

set -euo pipefail

set_env_var() {
  local file="$1" key="$2" value="$3"
  if [ ! -f "$file" ]; then
    echo "ERROR: $file does not exist yet — did env:copy run first?" >&2
    exit 1
  fi
  if grep -q "^${key}=" "$file"; then
    sed -i "s#^${key}=.*#${key}=${value}#" "$file"
  else
    echo "${key}=${value}" >> "$file"
  fi
}

: "${JWT_SECRET:?JWT_SECRET must be set (from the GitHub Secret of the same name)}"
: "${JICOFO_COMPONENT_SECRET:?}"
: "${JICOFO_AUTH_PASSWORD:?}"
: "${JVB_AUTH_PASSWORD:?}"
: "${JITSI_PUBLIC_URL:?}"

for svc in auth-service task-service messaging-service tracking-service; do
  set_env_var "apps/$svc/.env" "JWT_SECRET" "$JWT_SECRET"
done

set_env_var "docker/jitsi.env" "JICOFO_COMPONENT_SECRET" "$JICOFO_COMPONENT_SECRET"
set_env_var "docker/jitsi.env" "JICOFO_AUTH_PASSWORD" "$JICOFO_AUTH_PASSWORD"
set_env_var "docker/jitsi.env" "JVB_AUTH_PASSWORD" "$JVB_AUTH_PASSWORD"
set_env_var "docker/jitsi.env" "PUBLIC_URL" "$JITSI_PUBLIC_URL"

echo "Secrets written to apps/*/.env and docker/jitsi.env"
