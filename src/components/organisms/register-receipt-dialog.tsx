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
import { registerRentReceiptAction } from "@/app/gestao/locacoes/actions";
import type { ActionState } from "@/lib/action-result";

/**
 * Lançar um pix que caiu na nossa conta: só valor e dia, como está no extrato
 * do banco. O sistema decide quais diárias ele paga (a mais antiga primeiro).
 */
export function RegisterReceiptDialog({ rentalId }: { rentalId: string }) {
  const [open, setOpen] = useState(false);
  const today = useState(() => todayISOInBrasilia())[0];
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    registerRentReceiptAction,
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
        <Button size="sm">Registrar pix</Button>
      </DialogTrigger>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Registrar pix</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          Lance como está no extrato do banco. O pix paga o aluguel em aberto,
          do mais antigo para a frente; o que sobrar fica de crédito.
        </p>
        <ActionForm action={formAction} className="space-y-4">
          <input type="hidden" name="rentalId" value={rentalId} />
          <MoneyField label="Valor (R$)" name="amount" required />
          <InputField
            label="Dia do pix"
            name="receivedAt"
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
