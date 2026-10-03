"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { HandCoins } from "lucide-react";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import { Checkbox } from "@/components/atoms/checkbox";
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
import { settleChargeAction } from "@/app/gestao/financeiro/actions";
import type { ActionState } from "@/lib/action-result";

/**
 * Dar baixa numa cobrança em aberto que o cliente pagou POR FORA (nosso pix).
 * Quando ela existe no Asaas, a baixa vai junto para lá como "recebida em
 * dinheiro" — senão ela seguiria vencendo e cobrando o cliente de novo.
 */
export function SettleChargeButton({
  paymentId,
  rentalId,
  customerId,
  amountDue,
  atAsaas,
}: {
  paymentId: string;
  rentalId?: string | null;
  customerId?: string | null;
  /** Valor devido hoje (principal + multa/juros) — default do campo. */
  amountDue: number;
  /** A cobrança existe no Asaas (a baixa propaga para lá). */
  atAsaas: boolean;
}) {
  const [open, setOpen] = useState(false);
  const today = useState(() => todayISOInBrasilia())[0];
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    settleChargeAction,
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
        <Button
          variant="ghost"
          size="icon"
          title="Dar baixa (recebido por fora)"
          className="text-muted-foreground hover:text-primary"
        >
          <HandCoins className="h-4 w-4" />
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Dar baixa</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          {atAsaas
            ? "A cobrança será marcada como recebida em dinheiro no Asaas, com este valor e data — o cliente deixa de ser cobrado."
            : "Registro local: esta cobrança não existe no Asaas."}
        </p>
        <ActionForm action={formAction} className="space-y-4">
          <input type="hidden" name="paymentId" value={paymentId} />
          <input type="hidden" name="rentalId" value={rentalId ?? ""} />
          <input type="hidden" name="customerId" value={customerId ?? ""} />
          <MoneyField
            label="Quanto foi pago (R$)"
            name="paidValue"
            required
            defaultValue={amountDue}
          />
          <InputField
            label="Quando foi pago"
            name="paidAt"
            type="date"
            required
            defaultValue={today}
          />
          {atAsaas ? (
            <label className="flex items-center gap-2 text-sm">
              <Checkbox name="notifyCustomer" value="1" />
              Avisar o cliente pelo Asaas
            </label>
          ) : null}
          {state.error ? (
            <p className="text-sm text-destructive">{state.error}</p>
          ) : null}
          <div className="flex justify-end">
            <Button type="submit" disabled={pending}>
              {pending ? "Registrando…" : "Confirmar recebimento"}
            </Button>
          </div>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
