# Build context must be the monorepo root, e.g.:
#   docker build -f apps/tracking-service/Dockerfile -t tracking-service .
FROM node:20-alpine AS base
RUN apk add --no-cache openssl
RUN npm install -g pnpm@9

FROM base AS deps
WORKDIR /repo
COPY pnpm-workspace.yaml package.json ./
COPY packages/shared-types/package.json packages/shared-types/package.json
COPY packages/shared-utils/package.json packages/shared-utils/package.json
COPY apps/tracking-service/package.json apps/tracking-service/package.json
RUN pnpm install --frozen-lockfile=false

FROM deps AS build
WORKDIR /repo
COPY packages/shared-types packages/shared-types
COPY packages/shared-utils packages/shared-utils
COPY apps/tracking-service apps/tracking-service
RUN pnpm --filter @pmtool/tracking-service... run build

FROM base AS runner
WORKDIR /repo
ENV NODE_ENV=production
COPY --from=build /repo/node_modules ./node_modules
COPY --from=build /repo/packages ./packages
COPY --from=build /repo/apps/tracking-service/dist ./apps/tracking-service/dist
COPY --from=build /repo/apps/tracking-service/node_modules ./apps/tracking-service/node_modules
COPY --from=build /repo/apps/tracking-service/prisma ./apps/tracking-service/prisma
COPY --from=build /repo/apps/tracking-service/package.json ./apps/tracking-service/package.json

WORKDIR /repo/apps/tracking-service
EXPOSE 4004
CMD ["node", "dist/index.js"]
