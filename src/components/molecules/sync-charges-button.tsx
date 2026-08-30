"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/atoms/button";
import {
  syncChargesAction,
  type SyncState,
} from "@/app/gestao/financeiro/actions";

/**
 * Backfill/reconcile charges from Asaas so the metrics see charges created in
 * the panel, before tracking, or whose webhook was missed.
 */
export function SyncChargesButton() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [state, setState] = useState<SyncState>({});

  const sync = () => {
    startTransition(async () => {
      const result = await syncChargesAction();
      setState(result);
      if (result.ok) router.refresh();
    });
  };

  return (
    <div className="flex items-center gap-2">
      <Button type="button" variant="outline" disabled={pending} onClick={sync}>
        <RefreshCw className={`mr-1 h-4 w-4 ${pending ? "animate-spin" : ""}`} />
        {pending ? "Sincronizando…" : "Sincronizar do Asaas"}
      </Button>
      {state.summary ? (
        <span className="text-xs text-muted-foreground">{state.summary}</span>
      ) : null}
      {state.error ? (
        <span className="text-xs text-destructive">{state.error}</span>
      ) : null}
    </div>
  );
}
