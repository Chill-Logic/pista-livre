"use client";

import { io, type Socket } from "socket.io-client";

let socket: Socket | null = null;

/**
 * Lazily creates a single browser-side Socket.io connection to our custom
 * server (same origin). Reused across the app so we never open duplicates.
 */
export function getSocket(): Socket {
  if (!socket) {
    socket = io({
      path: "/socket.io",
      transports: ["websocket"],
      autoConnect: true,
    });
  }
  return socket;
}
