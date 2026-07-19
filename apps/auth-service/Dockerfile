# Build context must be the monorepo root, e.g.:
#   docker build -f apps/auth-service/Dockerfile -t auth-service .
FROM node:20-alpine AS base
RUN apk add --no-cache openssl
RUN npm install -g pnpm@9

FROM base AS deps
WORKDIR /repo
COPY pnpm-workspace.yaml package.json ./
COPY packages/shared-types/package.json packages/shared-types/package.json
COPY packages/shared-utils/package.json packages/shared-utils/package.json
COPY apps/auth-service/package.json apps/auth-service/package.json
RUN pnpm install --frozen-lockfile=false

FROM deps AS build
WORKDIR /repo
COPY packages/shared-types packages/shared-types
COPY packages/shared-utils packages/shared-utils
COPY apps/auth-service apps/auth-service
RUN pnpm --filter @pmtool/auth-service... run build

FROM base AS runner
WORKDIR /repo
ENV NODE_ENV=production
COPY --from=build /repo/node_modules ./node_modules
COPY --from=build /repo/packages ./packages
COPY --from=build /repo/apps/auth-service/dist ./apps/auth-service/dist
COPY --from=build /repo/apps/auth-service/node_modules ./apps/auth-service/node_modules
COPY --from=build /repo/apps/auth-service/prisma ./apps/auth-service/prisma
COPY --from=build /repo/apps/auth-service/package.json ./apps/auth-service/package.json

WORKDIR /repo/apps/auth-service
EXPOSE 4001
CMD ["node", "dist/index.js"]
