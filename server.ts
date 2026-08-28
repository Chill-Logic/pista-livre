import { createServer } from "node:http";
import { parse } from "node:url";
import next from "next";
import { Server as SocketIOServer } from "socket.io";
import { env } from "./src/infra/config/env";
import { setSocketServer } from "./src/infra/events/socket-registry";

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
    cors: { origin: dev ? true : env.APP_URL },
  });

  io.on("connection", (socket) => {
    if (dev) console.log(`[ws] client connected: ${socket.id}`);
    socket.on("disconnect", () => {
      if (dev) console.log(`[ws] client disconnected: ${socket.id}`);
    });
  });

  // Expose the server to the SocketEventBus adapter.
  setSocketServer(io);

  httpServer.listen(env.PORT, () => {
    console.log(`▶ Pista Livre ready on http://localhost:${env.PORT} (${env.NODE_ENV})`);
  });
}

main().catch((error) => {
  console.error("Failed to start server:", error);
  process.exit(1);
});
