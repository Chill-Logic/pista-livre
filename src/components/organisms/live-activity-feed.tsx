"use client";

import { useState } from "react";
import { useRealtimeEvent } from "@/components/use-realtime";
import type { DomainEvent } from "@/core/shared/domain-events";

interface FeedItem {
  key: string;
  label: string;
}

function describe(event: DomainEvent): string {
  switch (event.type) {
    case "vehicle.created":
      return `Veículo ${event.payload.plate} cadastrado`;
    case "vehicle.status_changed":
      return `Veículo ${event.payload.plate} → ${event.payload.status}`;
    case "rental.status_changed":
      return `Locação ${event.payload.code} → ${event.payload.status}`;
    case "payment.updated":
      return `Pagamento ${event.payload.paymentId} → ${event.payload.status}`;
    case "document.signed":
      return `Documento ${event.payload.documentId} assinado`;
    default:
      return "Evento";
  }
}

export function LiveActivityFeed() {
  const [items, setItems] = useState<FeedItem[]>([]);

  useRealtimeEvent<DomainEvent>("domain.event", (event) => {
    setItems((prev) =>
      [
        {
          key: `${event.type}-${prev.length}-${JSON.stringify(event.payload)}`,
          label: describe(event),
        },
        ...prev,
      ].slice(0, 15),
    );
  });

  if (items.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Aguardando eventos… as ações do sistema aparecem aqui em tempo real.
      </p>
    );
  }

  return (
    <ul className="space-y-2">
      {items.map((item) => (
        <li
          key={item.key}
          className="flex items-center gap-2 text-sm text-foreground/80"
        >
          <span className="h-1.5 w-1.5 rounded-full bg-primary" />
          {item.label}
        </li>
      ))}
    </ul>
  );
}
