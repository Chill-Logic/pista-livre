"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/atoms/button";
import type { ActionState } from "@/lib/action-result";

type Action = (state: ActionState, fd: FormData) => Promise<ActionState>;

/**
 * Links a local customer to its Asaas counterpart (same CPF). Rendered inside a
 * clickable row, so it stops click propagation to avoid navigating away.
 */
export function LinkAsaasButton({
  customerId,
  asaasCustomerId,
  action,
}: {
  customerId: string;
  asaasCustomerId: string;
  action: Action;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    action,
    {},
  );
  const router = useRouter();

  useEffect(() => {
    if (state.ok) router.refresh();
  }, [state.ok, router]);

  return (
    <form action={formAction} onClick={(e) => e.stopPropagation()}>
      <input type="hidden" name="customerId" value={customerId} />
      <input type="hidden" name="asaasCustomerId" value={asaasCustomerId} />
      <Button type="submit" size="sm" variant="outline" disabled={pending}>
        {pending ? "Vinculando…" : "Vincular ao Asaas"}
      </Button>
      {state.error ? (
        <span className="ml-2 text-xs text-destructive">{state.error}</span>
      ) : null}
    </form>
  );
}
