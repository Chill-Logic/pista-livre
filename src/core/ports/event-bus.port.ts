import type { DomainEvent } from "../shared/domain-events";

/**
 * Outbound port for publishing domain events. Concrete adapters bridge to the
 * transport of the day (Socket.io today, a message broker tomorrow) without the
 * domain changing.
 */
export interface EventBus {
  publish(event: DomainEvent): void;
}
