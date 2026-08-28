import type { Server as SocketIOServer } from "socket.io";
import type { EventBus } from "@/core/ports/event-bus.port";
import type { DomainEvent } from "@/core/shared/domain-events";

/** Channel every domain event is mirrored onto, for activity-feed style UIs. */
export const DOMAIN_EVENT_CHANNEL = "domain.event";

/**
 * Bridges the domain EventBus to Socket.io. Each domain event is emitted both
 * under its own name (targeted listeners) and on a shared channel (feeds).
 * The getter indirection means the server can be wired after this is built.
 */
export class SocketEventBus implements EventBus {
  constructor(private readonly getServer: () => SocketIOServer | null) {}

  publish(event: DomainEvent): void {
    const io = this.getServer();
    if (!io) return; // No realtime layer attached (e.g. seed scripts) — no-op.

    io.emit(event.type, event.payload);
    io.emit(DOMAIN_EVENT_CHANNEL, event);
  }
}
