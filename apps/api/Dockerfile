# Node.js 22 LTS (see ADR-001)
FROM node:22-slim AS base
WORKDIR /app
RUN apt-get update -y && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
RUN corepack enable

FROM base AS deps
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml* ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json ./apps/api/
RUN pnpm install --filter @synaprule/api...

FROM deps AS runner
COPY tsconfig.base.json ./
COPY packages/shared ./packages/shared
COPY apps/api ./apps/api
RUN pnpm --filter @synaprule/shared build && pnpm --filter @synaprule/api db:generate
EXPOSE 4000
CMD ["pnpm", "--filter", "@synaprule/api", "dev"]
