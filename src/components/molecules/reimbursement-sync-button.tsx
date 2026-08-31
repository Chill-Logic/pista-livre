"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import type { ActionState } from "@/lib/action-result";

type Action = (state: ActionState, fd: FormData) => Promise<ActionState>;

/**
 * "Sincronizar status" — re-reads the transfer's authoritative status at the
 * provider and settles the request (PAID/FAILED). Handy in sandbox or before the
 * webhook callback URL is public.
 */
export function ReimbursementSyncButton({
  id,
  action,
}: {
  id: string;
  action: Action;
}) {
  const router = useRouter();
  const [state, dispatch, pending] = useActionState<ActionState, FormData>(
    action,
    {},
  );

  useEffect(() => {
    if (state.ok) router.refresh();
  }, [state.ok, router]);

  return (
    <ActionForm action={dispatch}>
      <input type="hidden" name="id" value={id} />
      <Button type="submit" variant="ghost" size="sm" disabled={pending}>
        <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${pending ? "animate-spin" : ""}`} />
        {pending ? "Sincronizando…" : "Sincronizar status"}
      </Button>
      {state.error ? (
        <p className="mt-1 text-xs text-destructive">{state.error}</p>
      ) : null}
    </ActionForm>
  );
}
