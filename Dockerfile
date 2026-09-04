# --- Base ---
FROM node:22-slim AS base
# OpenSSL for Prisma's query engine; Chromium + fonts for contract PDF
# generation (Puppeteer). fonts-liberation provides Arial-metric fonts.
RUN apt-get update -y \
    && apt-get install -y --no-install-recommends \
       openssl chromium fonts-liberation fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
# Use the system Chromium instead of Puppeteer downloading its own.
ENV NEXT_TELEMETRY_DISABLED=1 \
    PUPPETEER_SKIP_DOWNLOAD=1 \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium

# --- Dependencies ---
FROM base AS deps
COPY package.json package-lock.json* ./
RUN npm ci

# --- Build ---
FROM base AS build
# Placeholder env just to satisfy config validation at build time. Real values
# are injected at runtime by compose/Railway; nothing connects to these.
ENV DATABASE_URL="postgresql://build:build@localhost:5432/build?schema=public" \
    AUTH_SECRET="build-time-placeholder"
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx prisma generate
RUN npm run build

# --- Runtime ---
FROM base AS runner
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
COPY --from=build /app/public ./public
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/server.ts ./server.ts
COPY --from=build /app/next.config.ts ./next.config.ts
COPY --from=build /app/tsconfig.json ./tsconfig.json
COPY --from=build /app/src ./src
# docs/contracts alimenta o seed do template de contrato (db:seed:config).
COPY --from=build /app/docs ./docs

EXPOSE 3000
# Migrations + config seed (idempotente, sem dados de demo) + boot Next/Socket.io.
CMD ["sh", "-c", "npm run db:recover && npm run db:deploy && npm run db:seed:config && npm run db:backfill:encrypt && npm run start"]
