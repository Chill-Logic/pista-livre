# --- Base ---
FROM node:22-slim AS base
# OpenSSL for Prisma's query engine; Chromium + fonts for contract PDF
# generation (Puppeteer). fonts-liberation provides Arial-metric fonts.
# ffmpeg converts audio attachments (a WhatsApp .ogg) to MP3, which every
# browser plays (Safari/iPhone does not play Ogg).
RUN apt-get update -y \
    && apt-get install -y --no-install-recommends \
       openssl chromium fonts-liberation fonts-dejavu-core ffmpeg \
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

# --- Dependencies (produção) ---
# Só o que o runtime precisa: sem eslint/tailwind/postcss/typescript/@types.
# `tsx` e `prisma` são dependencies (não devDeps) justamente porque o boot os
# usa: migrate deploy, seeds/backfills e o próprio server.
FROM base AS prod-deps
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev
COPY prisma ./prisma
RUN npx prisma generate

# --- Build ---
FROM base AS build
# Placeholder env just to satisfy config validation at build time. Real values
# are injected at runtime by compose/Railway; nothing connects to these.
ENV DATABASE_URL="postgresql://build:build@localhost:5432/build?schema=public" \
    AUTH_SECRET="build-time-placeholder"
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# `npm run build` já roda `prisma generate` antes do `next build`.
RUN npm run build
# Base de IP (país + provedor) da ficha técnica do lead. Sem rede no build, o
# sistema sobe sem ela (só não mostra país/provedor).
RUN node scripts/geoip-download.mjs && mkdir -p data/geoip

# --- Runtime ---
FROM base AS runner
# O V8 dimensiona o heap default pela RAM do HOST — numa máquina Railway ele
# acha que tem vários GB e o GC fica preguiçoso, então o RSS só sobe. O teto
# segura isso. Headroom pro pior caso (upload de vistoria: bodySizeLimit 64mb
# bufferizado no middleware + na server action). Override via env no Railway.
ENV NODE_ENV=production \
    NODE_OPTIONS=--max-old-space-size=384
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
COPY --from=build /app/public ./public
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/server.ts ./server.ts
COPY --from=build /app/next.config.ts ./next.config.ts
COPY --from=build /app/tsconfig.json ./tsconfig.json
COPY --from=build /app/src ./src
COPY --from=build /app/data/geoip ./data/geoip
# docs/contracts alimenta o seed do template de contrato (db:seed:config).
COPY --from=build /app/docs ./docs

EXPOSE 3000
# Migrations + config seed (idempotente, sem dados de demo) + boot Next/Socket.io.
# `prisma/recover-failed-migrations.ts` e `prisma/backfill-encrypt.ts` NÃO rodam
# mais no boot (2026-12): são manuais (`npm run db:recover` / `db:backfill:encrypt`,
# ver o cabeçalho de cada um para quando usar).
# Sem `npm run`: cada wrapper do npm é um processo node de ~60MB parado esperando
# o filho. Chamamos os binários direto, e `exec` no último deixa o Node como PID 1
# (recebe o SIGTERM do orquestrador e encerra limpo).
CMD ["sh", "-c", "node_modules/.bin/prisma migrate deploy && node --env-file-if-exists=.env --import tsx prisma/seed-config.ts && exec node --env-file-if-exists=.env --import tsx server.ts"]
