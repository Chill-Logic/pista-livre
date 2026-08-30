"use client";

import { useActionState, useEffect, useState } from "react";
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
import { InputField } from "@/components/molecules/input-field";
import { SelectField } from "@/components/molecules/select-field";
import { MoneyField } from "@/components/molecules/money-field";
import { PAYMENT_PURPOSES } from "@/core/payments/payment.entity";
import { paymentMethodLabel, paymentPurposeLabel } from "@/lib/labels";
import type { ActionState } from "@/lib/action-result";

type Action = (state: ActionState, fd: FormData) => Promise<ActionState>;

const METHODS = ["PIX", "BOLETO"] as const;

/**
 * Ad-hoc charge on a rental: staff triggers an Asaas charge (pix/boleto) on
 * demand. The customer is find-or-create linked by CPF behind the scenes; the
 * local Payment carries `purpose` + `externalReference` so a webhook can
 * attribute the payment back to this rental.
 */
export function ChargeFormDialog({
  rentalId,
  customerId,
  action,
}: {
  rentalId: string;
  customerId: string;
  action: Action;
}) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    action,
    {},
  );
  const router = useRouter();

  useEffect(() => {
    if (state.ok) {
      setOpen(false);
      router.refresh();
    }
  }, [state.ok, router]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>Nova cobrança</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Nova cobrança</DialogTitle>
          <DialogDescription>
            Emite uma cobrança no Asaas para esta locação. O cliente é vinculado
            automaticamente pelo CPF.
          </DialogDescription>
        </DialogHeader>

        <ActionForm action={formAction} className="space-y-4">
          <input type="hidden" name="rentalId" value={rentalId} />
          <input type="hidden" name="customerId" value={customerId} />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <SelectField
              label="Finalidade"
              name="purpose"
              defaultValue="RENT"
              options={PAYMENT_PURPOSES.map((p) => ({
                value: p,
                label: paymentPurposeLabel(p),
              }))}
            />
            <SelectField
              label="Forma"
              name="method"
              defaultValue="PIX"
              options={METHODS.map((m) => ({
                value: m,
                label: paymentMethodLabel(m),
              }))}
            />
            <MoneyField label="Valor (R$)" name="amount" required />
            <InputField label="Vencimento" name="dueDate" type="date" required />
          </div>

          <InputField
            label="Descrição (opcional)"
            name="description"
            placeholder="Ex.: Aluguel semana 12/03"
          />

          {state.error ? (
            <p className="text-sm text-destructive">{state.error}</p>
          ) : null}

          <div className="flex justify-end">
            <Button type="submit" disabled={pending}>
              {pending ? "Emitindo…" : "Emitir cobrança"}
            </Button>
          </div>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
