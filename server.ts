import { createServer } from "node:http";
import { parse } from "node:url";
import next from "next";
import { Server as SocketIOServer } from "socket.io";
import { env } from "./src/infra/config/env";
import { setSocketServer } from "./src/infra/events/socket-registry";
import { identifySocketHandshake } from "./src/lib/socket-auth";
import { runRentBillingJob } from "./src/infra/jobs/rent-billing.job";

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
  const runBilling = () =>
    runRentBillingJob()
      .then((r) =>
        console.log(`[rent-billing] created=${r.created} skipped=${r.skipped}`),
      )
      .catch((error) => console.error("[rent-billing] failed:", error));
  // O primeiro tick espera o boot passar: migrate deploy, seeds e o backfill de
  // criptografia rodam juntos e são o pico de memória do container.
  setTimeout(runBilling, 30_000);
  setInterval(runBilling, 60 * 60 * 1000);
}

main().catch((error) => {
  console.error("Failed to start server:", error);
  process.exit(1);
});
