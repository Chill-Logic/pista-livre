"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import { badgeVariants } from "@/components/atoms/badge";
import {
  rentalStatusVariant,
  type RentalOption,
} from "@/components/molecules/rental-status-badge";
import { rentalStatusLabel } from "@/lib/labels";
import { cn } from "@/lib/utils";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/atoms/select";
import { linkInvoiceToRentalAction } from "@/app/gestao/clientes/actions";
import type { ActionState } from "@/lib/action-result";

/** Backfill: link an Asaas invoice (created outside the system) to a rental. */
export function LinkInvoiceButton({
  invoiceId,
  customerId,
  rentals,
}: {
  invoiceId: string;
  customerId: string;
  rentals: RentalOption[];
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    linkInvoiceToRentalAction,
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
      <input type="hidden" name="invoiceId" value={invoiceId} />
      <input type="hidden" name="customerId" value={customerId} />
      <Select name="rentalId">
        <SelectTrigger className="h-8 w-36">
          <SelectValue placeholder="Vincular a…" />
        </SelectTrigger>
        <SelectContent>
          {rentals.map((r) => (
            <SelectItem key={r.id} value={r.id}>
              <span className="flex w-full items-center gap-2">
                <span className="truncate">{r.code}</span>
                {/* <span>, não o <Badge> (div): isto também vai dentro do
                    botão do trigger, que só aceita conteúdo inline. */}
                <span
                  className={cn(
                    badgeVariants({ variant: rentalStatusVariant(r.status) }),
                    "shrink-0 px-2 py-0 text-[10px]",
                  )}
                >
                  {rentalStatusLabel(r.status)}
                </span>
              </span>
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
