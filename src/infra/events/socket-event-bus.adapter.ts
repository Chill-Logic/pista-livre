import type { Server as SocketIOServer } from "socket.io";
import type { EventBus } from "@/core/ports/event-bus.port";
import type { DomainEvent } from "@/core/shared/domain-events";

/** Channel every domain event is mirrored onto, for activity-feed style UIs. */
export const DOMAIN_EVENT_CHANNEL = "domain.event";

/** Staff room — receives every event (dashboards, global lists). */
const STAFF_ROOM = "staff";

/**
 * Bridges the domain EventBus to Socket.io, SCOPED BY ROOM so a customer never
 * receives another customer's events. Sockets are authenticated on connect
 * (server.ts): staff join `staff`, customers join `customer:<id>`.
 *
 * Every event goes to the staff room. Events whose payload carries a
 * `customerId` are ALSO delivered to that customer's private room. The
 * aggregate feed channel is staff-only. The getter indirection means the server
 * can be wired after this is built.
 */
export class SocketEventBus implements EventBus {
  constructor(private readonly getServer: () => SocketIOServer | null) {}

  publish(event: DomainEvent): void {
    const io = this.getServer();
    if (!io) return; // No realtime layer attached (e.g. seed scripts) — no-op.

    // Staff see everything, under the event name and on the aggregate feed.
    io.to(STAFF_ROOM).emit(event.type, event.payload);
    io.to(STAFF_ROOM).emit(DOMAIN_EVENT_CHANNEL, event);

    // Customer-scoped events also reach only that customer's room.
    const payload = event.payload as { customerId?: string | null };
    if (typeof payload.customerId === "string" && payload.customerId) {
      io.to(`customer:${payload.customerId}`).emit(event.type, event.payload);
    }
  }
}
