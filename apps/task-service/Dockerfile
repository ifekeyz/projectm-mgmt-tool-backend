# Build context must be the monorepo root, e.g.:
#   docker build -f apps/task-service/Dockerfile -t task-service .
FROM node:20-alpine AS base
RUN apk add --no-cache openssl
RUN npm install -g pnpm@9

FROM base AS deps
WORKDIR /repo
COPY pnpm-workspace.yaml package.json ./
COPY packages/shared-types/package.json packages/shared-types/package.json
COPY packages/shared-utils/package.json packages/shared-utils/package.json
COPY apps/task-service/package.json apps/task-service/package.json
RUN pnpm install --frozen-lockfile=false

FROM deps AS build
WORKDIR /repo
COPY packages/shared-types packages/shared-types
COPY packages/shared-utils packages/shared-utils
COPY apps/task-service apps/task-service
RUN pnpm --filter @pmtool/task-service... run build

FROM base AS runner
WORKDIR /repo
ENV NODE_ENV=production
COPY --from=build /repo/node_modules ./node_modules
COPY --from=build /repo/packages ./packages
COPY --from=build /repo/apps/task-service/dist ./apps/task-service/dist
COPY --from=build /repo/apps/task-service/node_modules ./apps/task-service/node_modules
COPY --from=build /repo/apps/task-service/prisma ./apps/task-service/prisma
COPY --from=build /repo/apps/task-service/package.json ./apps/task-service/package.json

WORKDIR /repo/apps/task-service
EXPOSE 4002
CMD ["node", "dist/index.js"]
