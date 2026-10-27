"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/atoms/dialog";
import { InputField } from "@/components/molecules/input-field";
import { MoneyField } from "@/components/molecules/money-field";
import { todayISOInBrasilia } from "@/core/shared/date";
import { addCustomerDebtPaymentAction } from "@/app/gestao/clientes/debt-actions";
import { formatCurrency } from "@/lib/format";
import type { ActionState } from "@/lib/action-result";

/** Pagamento à vista no débito, fora da diária. */
export function CustomerDebtPaymentDialog({
  customerId,
  debtId,
  balance,
}: {
  customerId: string;
  debtId: string;
  balance: number;
}) {
  const [open, setOpen] = useState(false);
  const today = useState(() => todayISOInBrasilia())[0];
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    addCustomerDebtPaymentAction,
    {},
  );
  const router = useRouter();

  useEffect(() => {
    if (state.ok) {
      setOpen(false);
      router.refresh();
    }
  }, [state, router]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          Pagamento direto
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Pagamento direto</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          Valor pago à vista neste débito, fora da diária. Falta{" "}
          {formatCurrency(balance)}.
        </p>
        <ActionForm action={formAction} className="space-y-4">
          <input type="hidden" name="customerId" value={customerId} />
          <input type="hidden" name="debtId" value={debtId} />
          <MoneyField label="Valor (R$)" name="amount" required />
          <InputField
            label="Dia do pagamento"
            name="paidAt"
            type="date"
            required
            defaultValue={today}
          />
          <InputField label="Observação (opcional)" name="notes" />
          {state.error ? (
            <p className="text-sm text-destructive">{state.error}</p>
          ) : null}
          <div className="flex justify-end">
            <Button type="submit" disabled={pending}>
              {pending ? "Salvando…" : "Registrar"}
            </Button>
          </div>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
