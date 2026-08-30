"use client";

import { useRouter } from "next/navigation";
import { useRealtimeEvent } from "@/components/use-realtime";

interface InvoiceEventPayload {
  invoiceId: string;
  status: string;
  rentalId: string | null;
}

/**
 * Keeps NF (NFS-e) lists live: an INVOICE_* webhook (authorized/canceled/…)
 * publishes `invoice.updated` and we refresh the RSC — the status itself is
 * read-through, so a refresh re-fetches it. Scope by `rentalId` on a rental
 * view; omit it (customer/portal financial hub) to refresh on any invoice change.
 */
export function InvoicesLiveRefresh({ rentalId }: { rentalId?: string }) {
  const router = useRouter();

  useRealtimeEvent<InvoiceEventPayload>("invoice.updated", (payload) => {
    if (!rentalId || payload.rentalId === rentalId) router.refresh();
  });

  return null;
}
