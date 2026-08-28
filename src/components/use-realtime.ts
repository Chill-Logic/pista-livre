"use client";

import { useEffect, useRef, useState } from "react";
import { getSocket } from "@/lib/socket-client";

/** Subscribe to a single realtime event for the lifetime of the component. */
export function useRealtimeEvent<T = unknown>(
  event: string,
  handler: (payload: T) => void,
): void {
  // Keep the latest handler without re-subscribing on every render.
  const ref = useRef(handler);
  ref.current = handler;

  useEffect(() => {
    const socket = getSocket();
    const listener = (payload: T) => ref.current(payload);
    socket.on(event, listener);
    return () => {
      socket.off(event, listener);
    };
  }, [event]);
}

/** Tracks whether the realtime connection is currently up. */
export function useRealtimeConnection(): boolean {
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const socket = getSocket();
    setConnected(socket.connected);

    const onConnect = () => setConnected(true);
    const onDisconnect = () => setConnected(false);
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
    };
  }, []);

  return connected;
}
