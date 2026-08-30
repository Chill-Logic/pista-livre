"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/atoms/select";
import { linkChargeToRentalAction } from "@/app/gestao/clientes/actions";
import type { ActionState } from "@/lib/action-result";

/** Backfill: link an Asaas charge (created outside the system) to a rental. */
export function LinkChargeButton({
  chargeId,
  customerId,
  rentals,
}: {
  chargeId: string;
  customerId: string;
  rentals: { id: string; code: string }[];
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    linkChargeToRentalAction,
    {},
  );
  const router = useRouter();

  useEffect(() => {
    if (state.ok) router.refresh();
  }, [state.ok, router]);

  if (rentals.length === 0) {
    return <span className="text-xs text-muted-foreground">sem locação</span>;
  }

  return (
    <ActionForm action={formAction} className="flex items-center gap-2">
      <input type="hidden" name="chargeId" value={chargeId} />
      <input type="hidden" name="customerId" value={customerId} />
      <Select name="rentalId">
        <SelectTrigger className="h-8 w-36">
          <SelectValue placeholder="Vincular a…" />
        </SelectTrigger>
        <SelectContent>
          {rentals.map((r) => (
            <SelectItem key={r.id} value={r.id}>
              {r.code}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button type="submit" size="sm" variant="outline" disabled={pending}>
        {pending ? "…" : "Vincular"}
      </Button>
      {state.error ? (
        <span className="text-xs text-destructive">{state.error}</span>
      ) : null}
    </ActionForm>
  );
}
