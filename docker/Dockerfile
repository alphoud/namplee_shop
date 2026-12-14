FROM node:24-alpine AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable && corepack prepare pnpm@10.12.1 --activate
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
ENV NEXT_STANDALONE=true
# Valeurs factices de build uniquement (non héritées par le stage runner)
ENV APP_ENV=local \
    APP_ROLE=web \
    APP_BASE_URL=http://127.0.0.1:3000 \
    DATABASE_URL=postgresql://build:build@127.0.0.1:5432/build \
    DATABASE_URL_DIRECT=postgresql://build:build@127.0.0.1:5432/build \
    PAYLOAD_SECRET=00000000000000000000000000000000 \
    BETTER_AUTH_SECRET=00000000000000000000000000000000 \
    S3_ENDPOINT=http://127.0.0.1:9000 \
    S3_REGION=us-east-1 \
    S3_BUCKET=build \
    S3_ACCESS_KEY_ID=build \
    S3_SECRET_ACCESS_KEY=build \
    MEDIA_PUBLIC_BASE_URL=http://127.0.0.1:9000/build \
    EMAIL_PROVIDER=console \
    EMAIL_FROM=build@namplee.local \
    JOBS_TICK_SECRET=000000000000000000000000 \
    IP_HASH_SALT=0000000000000000
RUN pnpm run build

FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"
ENV APP_ROLE="web"

RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs

COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/migrations ./migrations

USER nextjs
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1

CMD ["node", "server.js"]
