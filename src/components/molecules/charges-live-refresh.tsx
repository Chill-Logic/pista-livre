"use client";

import { useRouter } from "next/navigation";
import { useRealtimeEvent } from "@/components/use-realtime";

interface PaymentEventPayload {
  rentalId: string | null;
  paymentId: string;
  status?: string;
}

/**
 * Keeps a charges list live: any payment mutation — created (job/manual), status
 * change from a webhook (paid/overdue), edited or deleted (either side) —
 * publishes over Socket.io and we refresh the RSC. Scope by `rentalId` on a
 * rental view; omit it (e.g. the portal financial hub) to refresh on any change.
 */
export function ChargesLiveRefresh({ rentalId }: { rentalId?: string }) {
  const router = useRouter();

  const onEvent = (payload: PaymentEventPayload) => {
    if (!rentalId || payload.rentalId === rentalId) router.refresh();
  };

  useRealtimeEvent<PaymentEventPayload>("payment.updated", onEvent);
  useRealtimeEvent<PaymentEventPayload>("payment.created", onEvent);
  useRealtimeEvent<PaymentEventPayload>("payment.deleted", onEvent);

  return null;
}
