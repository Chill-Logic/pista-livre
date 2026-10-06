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
import { Textarea } from "@/components/atoms/textarea";
import { FormField } from "@/components/molecules/form-field";
import { InputField } from "@/components/molecules/input-field";
import { MoneyField } from "@/components/molecules/money-field";
import { todayISOInBrasilia } from "@/core/shared/date";
import { formatCurrency } from "@/lib/format";
import { addDebtPaymentAction } from "@/app/gestao/financeiro/debt-actions";
import type { ActionState } from "@/lib/action-result";

/**
 * Pagar um pedaço da dívida. São N por dívida (um pouco hoje, um pouco amanhã),
 * e o saldo é sempre a soma deles — por isso o diálogo mostra quanto falta e já
 * sugere esse valor, que é o caso de quitar de uma vez.
 */
export function DebtPaymentDialog({
  debtId,
  lenderName,
  outstanding,
}: {
  debtId: string;
  lenderName: string;
  outstanding: number;
}) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(0);
  const today = useState(() => todayISOInBrasilia())[0];
  const router = useRouter();

  const [state, dispatch, pending] = useActionState<ActionState, FormData>(
    addDebtPaymentAction,
    {},
  );

  useEffect(() => {
    if (!state.ok) return;
    setOpen(false);
    router.refresh();
  }, [state.ok, router]);

  const remaining = outstanding - amount;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          Registrar pagamento
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Pagar {lenderName}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          Falta <strong>{formatCurrency(outstanding)}</strong> para quitar. Pode
          pagar em pedaços — cada lançamento abate do saldo.
        </p>

        <ActionForm action={dispatch} className="space-y-4">
          <input type="hidden" name="debtId" value={debtId} />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <MoneyField
              label="Quanto pagamos (R$)"
              name="amount"
              required
              defaultValue={outstanding}
              onValueChange={setAmount}
            />
            <InputField
              label="Quando pagamos"
              name="paidAt"
              type="date"
              required
              defaultValue={today}
            />
          </div>

          {amount > 0 && remaining > 0.01 ? (
            <p className="text-xs text-muted-foreground">
              Sobra {formatCurrency(remaining)} em aberto depois deste pagamento.
            </p>
          ) : null}
          {amount > 0 && remaining <= 0.01 ? (
            <p className="text-xs text-success-foreground">
              Este pagamento quita a dívida.
            </p>
          ) : null}

          <FormField label="Observação (opcional)">
            <Textarea
              name="notes"
              rows={2}
              placeholder="Ex.: pix da conta Inter; combinado de abater no aluguel"
            />
          </FormField>

          {state.error ? (
            <p className="text-sm text-destructive">{state.error}</p>
          ) : null}

          <div className="flex justify-end">
            <Button type="submit" disabled={pending}>
              {pending ? "Salvando…" : "Registrar pagamento"}
            </Button>
          </div>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
