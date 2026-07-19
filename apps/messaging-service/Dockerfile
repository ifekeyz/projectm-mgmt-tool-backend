# Build context must be the monorepo root, e.g.:
#   docker build -f apps/messaging-service/Dockerfile -t messaging-service .
FROM node:20-alpine AS base
RUN apk add --no-cache openssl
RUN npm install -g pnpm@9

FROM base AS deps
WORKDIR /repo
COPY pnpm-workspace.yaml package.json ./
COPY packages/shared-types/package.json packages/shared-types/package.json
COPY packages/shared-utils/package.json packages/shared-utils/package.json
COPY apps/messaging-service/package.json apps/messaging-service/package.json
RUN pnpm install --frozen-lockfile=false

FROM deps AS build
WORKDIR /repo
COPY packages/shared-types packages/shared-types
COPY packages/shared-utils packages/shared-utils
COPY apps/messaging-service apps/messaging-service
RUN pnpm --filter @pmtool/messaging-service... run build

FROM base AS runner
WORKDIR /repo
ENV NODE_ENV=production
COPY --from=build /repo/node_modules ./node_modules
COPY --from=build /repo/packages ./packages
COPY --from=build /repo/apps/messaging-service/dist ./apps/messaging-service/dist
COPY --from=build /repo/apps/messaging-service/node_modules ./apps/messaging-service/node_modules
COPY --from=build /repo/apps/messaging-service/prisma ./apps/messaging-service/prisma
COPY --from=build /repo/apps/messaging-service/package.json ./apps/messaging-service/package.json

WORKDIR /repo/apps/messaging-service
EXPOSE 4003
CMD ["node", "dist/index.js"]
