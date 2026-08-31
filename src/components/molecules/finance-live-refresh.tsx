"use client";

import { useRef } from "react";
import { useRouter } from "next/navigation";
import { useRealtimeEvent } from "@/components/use-realtime";

/**
 * Keeps the Financeiro screen live: any money-moving webhook — Asaas (cobrança
 * paga/atualizada) or Inter/Asaas (transferência liquidada), plus NF — publishes
 * over Socket.io, so we refresh the RSC and the balances / extrato / inadimplência
 * update on their own, no manual reload. Bursts are coalesced into one refresh.
 */
export function FinanceLiveRefresh() {
  const router = useRouter();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refresh = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => router.refresh(), 400);
  };

  useRealtimeEvent("payment.created", refresh);
  useRealtimeEvent("payment.updated", refresh);
  useRealtimeEvent("payment.deleted", refresh);
  useRealtimeEvent("transfer.updated", refresh);
  useRealtimeEvent("reimbursement.updated", refresh);
  useRealtimeEvent("invoice.updated", refresh);
  useRealtimeEvent("bank.updated", refresh); // pix recebido no Inter

  return null;
}
