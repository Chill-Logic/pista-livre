# Pista Livre

Vehicle rental management platform. Next.js (App Router) on a custom Node
server, PostgreSQL via Prisma, real-time updates over WebSockets, inbound
webhooks from Asaas (payments) and Clicksign (e-signature), and PDF/image
document handling.

## Architecture

The code follows a **ports & adapters (hexagonal)** layout so the domain never
depends on frameworks or vendors:

```
src/
  core/        Domain — entities, use-case services, and PORT interfaces.
               Knows nothing about Next, Prisma, Socket.io, Asaas or Clicksign.
    vehicles/  documents/  payments/  webhooks/
    ports/     Outbound interfaces (EventBus, FileStorage, PdfGenerator,
               PaymentGateway, SignatureProvider).
    shared/    Errors, pagination, domain-event catalogue.
  infra/       Adapters that IMPLEMENT the ports (Prisma repositories, local
               storage, pdf-lib, Socket.io event bus, Asaas, Clicksign) plus the
               composition root (container.ts) — the only file that wires
               concretes to ports.
  app/         Presentation only — React Server Components, server actions and
               route handlers. Thin: they delegate to services from the container.
  components/  UI + client-side realtime hooks.
  lib/         Auth, HTTP/action error mapping, socket client.
server.ts      Custom server: Next request handler + Socket.io in one process.
```

Swapping an implementation (e.g. local storage → S3, Asaas → another gateway)
is a one-line change in `src/infra/container.ts`; no domain code changes. This
is where SOLID pays off — services depend on abstractions (DIP), ports are small
and focused (ISP), and adapters are interchangeable (LSP/OCP).

## Quick start (just run it)

Only Docker required. This builds the app, starts Postgres, applies migrations,
seeds an admin + sample vehicles, and boots the server:

```bash
docker compose up -d          # http://localhost:3000
```

Log in with `admin@pistalivre.dev` / `admin123`. Tear down with
`docker compose down` (add `-v` to also wipe the database and uploads).

## Local development (hot reload)

Prefer running the app on the host while Postgres stays in Docker:

```bash
cp .env.example .env          # then set AUTH_SECRET (openssl rand -base64 32)
docker compose up -d db       # just Postgres
npm install
npm run db:migrate            # create schema
npm run db:seed               # admin user + sample vehicles
npm run dev                   # http://localhost:3000 with hot reload
```

Requirements for this mode: Node 22+. The compose Postgres is published on host
port **5433** (not 5432, to avoid clashing with a Postgres you may already run),
which is what `.env.example`'s `DATABASE_URL` points to.

## What's implemented (foundation)

- **Auth** — Auth.js (credentials + JWT), protected dashboard.
- **Vehicles** — full vertical slice: list/filter, create, detail, status
  transitions with domain rules.
- **Realtime** — every domain event is pushed over Socket.io; the dashboard has
  a live activity feed and vehicle status updates in real time across clients.
- **Documents** — attach images to a vehicle (local storage adapter) and
  generate a datasheet PDF (`/api/vehicles/:id/datasheet`).
- **Webhooks** — `POST /api/webhooks/asaas` and `POST /api/webhooks/clicksign`
  with signature verification, idempotency (unique `provider+eventId`) and an
  append-only audit log.

## Integration docs

Reference documentation for the external providers we integrate with:

- **Asaas** (payments — PIX/boleto/card): https://docs.asaas.com/reference/comece-por-aqui
- **Clicksign** (e-signature): https://developers.clicksign.com/reference/comece-agora

## Next steps

Customers & rentals CRUD, Asaas charge creation wired to the rental flow, and
the Clicksign send-for-signature flow (the ports and adapters already exist).
Vehicle categories as a lookup table per vehicle type (currently free text).

## Deploy (Railway)

Railway runs the container from the `Dockerfile`. Because we host Socket.io in a
custom server, the app runs as a persistent service (not serverless). Set the
env vars from `.env.example`; `DATABASE_URL` is provided by the Railway Postgres
plugin. The start command applies migrations then boots the server.
