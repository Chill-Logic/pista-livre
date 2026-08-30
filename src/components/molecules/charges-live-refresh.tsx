"use client";

import { useRouter } from "next/navigation";
import { useRealtimeEvent } from "@/components/use-realtime";

interface PaymentUpdatedPayload {
  rentalId: string;
  paymentId: string;
  status: string;
}

/**
 * Keeps a rental's charges list live: when a payment webhook flips a charge's
 * status (e.g. the customer paid), the server publishes `payment.updated` over
 * Socket.io — we refresh the RSC so the list reflects it without a reload.
 */
export function ChargesLiveRefresh({ rentalId }: { rentalId: string }) {
  const router = useRouter();

  useRealtimeEvent<PaymentUpdatedPayload>("payment.updated", (payload) => {
    if (payload.rentalId === rentalId) router.refresh();
  });

  return null;
}
