"use client";

import { useRouter } from "next/navigation";
import { useRealtimeEvent } from "@/components/use-realtime";

interface PaymentEventPayload {
  rentalId: string;
  paymentId: string;
  status?: string;
}

/**
 * Keeps a rental's charges list live: any payment mutation for this rental —
 * created (job/manual), status change from a webhook (paid/overdue), edited or
 * deleted (either side) — publishes over Socket.io and we refresh the RSC.
 */
export function ChargesLiveRefresh({ rentalId }: { rentalId: string }) {
  const router = useRouter();

  const onEvent = (payload: PaymentEventPayload) => {
    if (payload.rentalId === rentalId) router.refresh();
  };

  useRealtimeEvent<PaymentEventPayload>("payment.updated", onEvent);
  useRealtimeEvent<PaymentEventPayload>("payment.created", onEvent);
  useRealtimeEvent<PaymentEventPayload>("payment.deleted", onEvent);

  return null;
}
