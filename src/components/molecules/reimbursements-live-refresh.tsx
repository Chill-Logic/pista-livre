"use client";

import { useRouter } from "next/navigation";
import { useRealtimeEvent } from "@/components/use-realtime";

interface ReimbursementEventPayload {
  id: string;
  customerId: string;
  rentalId: string | null;
  status?: string;
}

/**
 * Keeps reimbursement lists live: a request created (portal) or reviewed/settled
 * (staff approve/reject, transfer webhook) publishes over Socket.io and we
 * refresh the RSC. Scope by `rentalId` on the rental view; omit it on the global
 * staff queue to refresh on any reimbursement change.
 */
export function ReimbursementsLiveRefresh({
  rentalId,
}: {
  rentalId?: string;
}) {
  const router = useRouter();

  const onEvent = (payload: ReimbursementEventPayload) => {
    if (!rentalId || payload.rentalId === rentalId) router.refresh();
  };

  useRealtimeEvent<ReimbursementEventPayload>("reimbursement.created", onEvent);
  useRealtimeEvent<ReimbursementEventPayload>("reimbursement.updated", onEvent);

  return null;
}
