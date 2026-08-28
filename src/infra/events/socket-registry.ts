import type { Server as SocketIOServer } from "socket.io";

/**
 * Holds the Socket.io server instance created by the custom server (server.ts).
 *
 * It lives on globalThis rather than a module-scoped variable ON PURPOSE:
 * Next.js compiles server code into multiple bundle graphs, so server.ts and a
 * route handler each get their own copy of this module. A module-scoped
 * variable set in one copy would be invisible to the other. globalThis is
 * shared across the whole process, so the instance is visible everywhere.
 */
const globalForSocket = globalThis as unknown as {
  __pistaLivreIo?: SocketIOServer | null;
};

export function setSocketServer(server: SocketIOServer): void {
  globalForSocket.__pistaLivreIo = server;
}

export function getSocketServer(): SocketIOServer | null {
  return globalForSocket.__pistaLivreIo ?? null;
}
