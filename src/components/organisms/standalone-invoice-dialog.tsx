"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/atoms/dialog";
import {
  CustomerCombobox,
  type CustomerOption,
} from "@/components/molecules/customer-combobox";
import { SelectField } from "@/components/molecules/select-field";
import {
  rentalSelectOptions,
  type RentalOption,
} from "@/components/molecules/rental-status-badge";
import { MoneyField } from "@/components/molecules/money-field";
import { FormField } from "@/components/molecules/form-field";
import { Textarea } from "@/components/atoms/textarea";
import { issueStandaloneInvoiceAction } from "@/app/gestao/financeiro/actions";
import type { ActionState } from "@/lib/action-result";

const NO_RENTAL = "none";

/** Emit an NFS-e from the Financeiro screen: customer required, rental optional. */
export function StandaloneInvoiceDialog({
  customers,
  rentalsByCustomer,
}: {
  customers: CustomerOption[];
  rentalsByCustomer: Record<string, RentalOption[]>;
}) {
  const [open, setOpen] = useState(false);
  const [customerId, setCustomerId] = useState("");
  const [rentalId, setRentalId] = useState(NO_RENTAL);
  const router = useRouter();
  const [state, dispatch, pending] = useActionState<ActionState, FormData>(
    issueStandaloneInvoiceAction,
    {},
  );

  useEffect(() => {
    if (state.ok) {
      setOpen(false);
      router.refresh();
    }
  }, [state.ok, router]);

  const rentals = useMemo(
    () => (customerId ? (rentalsByCustomer[customerId] ?? []) : []),
    [customerId, rentalsByCustomer],
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">Emitir NF</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Emitir nota fiscal</DialogTitle>
          <DialogDescription>
            A nota é emitida para o cliente; vincular a uma locação é opcional.
          </DialogDescription>
        </DialogHeader>

        <ActionForm action={dispatch} className="space-y-4">
          <input type="hidden" name="customerId" value={customerId} />
          <input
            type="hidden"
            name="rentalId"
            value={rentalId === NO_RENTAL ? "" : rentalId}
          />

          <CustomerCombobox
            label="Cliente"
            options={customers}
            value={customerId}
            onChange={(id) => {
              setCustomerId(id);
              setRentalId(NO_RENTAL);
            }}
          />

          <SelectField
            label="Locação (opcional)"
            value={rentalId}
            onValueChange={setRentalId}
            options={[
              { value: NO_RENTAL, label: "Sem locação" },
              ...rentalSelectOptions(rentals),
            ]}
          />

          <MoneyField label="Valor (R$)" name="value" required />

          <FormField label="Descrição do serviço">
            <Textarea
              name="description"
              rows={3}
              required
              placeholder="Ex.: Locação de veículo — competência 08/2026"
            />
          </FormField>

          {state.error ? (
            <p className="text-sm text-destructive">{state.error}</p>
          ) : null}

          <div className="flex justify-end">
            <Button type="submit" disabled={pending}>
              {pending ? "Emitindo…" : "Emitir NF"}
            </Button>
          </div>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
