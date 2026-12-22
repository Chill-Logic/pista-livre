import { createServer } from "node:http";
import { parse } from "node:url";
import next from "next";
import { Server as SocketIOServer } from "socket.io";
import { env } from "./src/infra/config/env";
import { setSocketServer } from "./src/infra/events/socket-registry";
import { identifySocketHandshake } from "./src/lib/socket-auth";
import { runRentBillingJob } from "./src/infra/jobs/rent-billing.job";
import { runNotificationsJob } from "./src/infra/jobs/notifications.job";
import { withJobLock } from "./src/infra/jobs/job-lock";
import { runSuspicionSweep } from "./src/infra/crm/suspicion-sweep";
import { container } from "./src/infra/container";
import { claimRequestKey } from "./src/infra/http/request-keys";
import { FULL_SWEEP_HOUR, hourInBrasilia } from "./src/core/search/search-index.service";
import { todayISOInBrasilia } from "./src/core/shared/date";

const dev = env.NODE_ENV !== "production";
const app = next({ dev });
const handle = app.getRequestHandler();

async function main() {
  await app.prepare();

  const httpServer = createServer((req, res) => {
    const parsedUrl = parse(req.url ?? "/", true);
    handle(req, res, parsedUrl);
  });

  // Socket.io shares the same HTTP server / process as Next, so server-side
  // domain events can be emitted straight to connected browsers.
  const io = new SocketIOServer(httpServer, {
    path: "/socket.io",
    // The SPA (WEBAPP_ORIGIN) connects cross-origin, Bearer in `auth.token`.
    cors: { origin: dev ? true : [env.APP_URL, ...env.WEBAPP_ORIGIN] },
  });

  // Authenticate every socket (SPA Bearer or session cookie) and reject anonymous
  // connections — domain events are scoped to rooms, so a socket must be tied to
  // a known realm/identity before it can receive anything.
  io.use(async (socket, nextFn) => {
    const identity = await identifySocketHandshake(socket.handshake);
    if (!identity) {
      nextFn(new Error("unauthorized"));
      return;
    }
    socket.data.identity = identity;
    nextFn();
  });

  io.on("connection", (socket) => {
    const identity = socket.data.identity as
      | { kind: string; id: string }
      | undefined;
    // Staff join a shared room (they see everything); a customer joins a private
    // room so they only receive events scoped to them.
    if (identity?.kind === "user") {
      socket.join("staff");
      // The person's own bell (notification.created goes only to them).
      socket.join(`user:${identity.id}`);
    } else if (identity?.kind === "customer") {
      socket.join(`customer:${identity.id}`);
    }
    if (dev) {
      console.log(
        `[ws] connected: ${socket.id} (${identity?.kind}:${identity?.id})`,
      );
    }
    socket.on("disconnect", () => {
      if (dev) console.log(`[ws] disconnected: ${socket.id}`);
    });
  });

  // Expose the server to the SocketEventBus adapter.
  setSocketServer(io);

  httpServer.listen(env.PORT, () => {
    console.log(`▶ Pista Livre ready on http://localhost:${env.PORT} (${env.NODE_ENV})`);
  });

  // Rent auto-billing: hourly, idempotent (dedups on our own Payment rows), so
  // re-runs are harmless. De hora em hora porque em cobrança DIÁRIA o cliente
  // precisa do pix cedo — de 6 em 6h a cobrança do dia podia nascer à noite.
  // Only ACTIVE rentals with auto-billing enabled are touched.
  // Every periodic job runs under a Postgres advisory lock: with two instances
  // (or a deploy overlapping the old container) only one runs each tick.
  const runBilling = () =>
    withJobLock("rent-billing", runRentBillingJob)
      .then((r) => {
        if (r) console.log(`[rent-billing] created=${r.created} skipped=${r.skipped}`);
      })
      .catch((error) => console.error("[rent-billing] failed:", error));
  // O primeiro tick espera o boot passar: migrate deploy, seeds e o backfill de
  // criptografia rodam juntos e são o pico de memória do container.
  setTimeout(runBilling, 30_000);
  setInterval(runBilling, 60 * 60 * 1000);

  // Universal search (Ctrl+K): the index is a projection of the real tables,
  // re-synced after every write (api/v1 + domain events). This timer catches
  // what changed elsewhere (webhooks, jobs, MCP, the clock turning a charge
  // overdue) and pulls the text of new PDF receipts/invoices first.
  // Incremental (only what changed); the full pass runs at boot (first pass of
  // the process) and once a day in the early morning in Brasília (one instance).
  const runSearch = async () => {
    try {
      await withJobLock("search", async () => {
        const pdfs = await container.documentTexts.run();
        const now = new Date();
        const fullToday =
          hourInBrasilia(now) >= FULL_SWEEP_HOUR &&
          (await claimRequestKey(`job:search-full:${todayISOInBrasilia(now)}`, "JOB", new Date(now.getTime() + 2 * 86_400_000)));
        const r = fullToday ? await container.searchIndex.sync() : await container.searchIndex.syncChanged();
        if (r.written || r.removed || pdfs || r.mode === "full") {
          console.log(`[search] ${r.mode} pdfs=${pdfs} written=${r.written} removed=${r.removed} total=${r.total} ${r.ms}ms`);
        }
      });
    } catch (error) {
      console.error("[search] sync failed:", error);
    }
  };
  setTimeout(runSearch, 45_000);
  setInterval(runSearch, 5 * 60 * 1000);

  // Notifications: the daily digest (once a day, at the admin's hour in
  // Brasília) and new "Pix para conciliar" suggestions. Every 10 minutes.
  const runNotifications = () =>
    withJobLock("notifications", () => runNotificationsJob())
      .then((r) => {
        if (r && (r.digest || r.pix || r.overdue)) console.log(`[notifications] digest=${r.digest} pix=${r.pix} overdue=${r.overdue}`);
      })
      .catch((error) => console.error("[notifications] failed:", error));
  setTimeout(runNotifications, 60_000);
  setInterval(runNotifications, 10 * 60 * 1000);

  // Suspect leads → their customers marked and files in quarantine (the
  // score changes as leads arrive). At boot and every 30 minutes.
  const runSuspicion = () =>
    withJobLock("suspicion", () => runSuspicionSweep()).catch((error) =>
      console.error("[suspicion] failed:", error),
    );
  setTimeout(runSuspicion, 75_000);
  setInterval(runSuspicion, 30 * 60 * 1000);
}

main().catch((error) => {
  console.error("Failed to start server:", error);
  process.exit(1);
});
