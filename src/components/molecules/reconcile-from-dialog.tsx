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
import { setRentReconcileFromAction } from "@/app/gestao/locacoes/actions";
import type { ActionState } from "@/lib/action-result";

/**
 * De quando a conciliação da diária começa a contar. Vazio = a partir da 1ª
 * cobrança de aluguel (útil quando o que veio antes foi acertado por fora).
 */
export function ReconcileFromDialog({
  rentalId,
  fromISO,
  isManual,
}: {
  rentalId: string;
  /** Início atual da conta (yyyy-mm-dd). */
  fromISO: string;
  /** O início foi definido à mão (senão vem da 1ª cobrança). */
  isManual: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    setRentReconcileFromAction,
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
          Contar a partir de
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Contar a partir de</DialogTitle>
          <DialogDescription>
            O dia em que a conciliação começa — o que veio antes fica de fora
            do devido e do pago.{" "}
            {isManual
              ? "Deixe em branco para voltar a contar da 1ª cobrança de aluguel."
              : "Hoje conta da 1ª cobrança de aluguel."}
          </DialogDescription>
        </DialogHeader>
        <ActionForm action={formAction} className="space-y-3">
          <input type="hidden" name="rentalId" value={rentalId} />
          <InputField
            label="Dia"
            name="from"
            type="date"
            defaultValue={isManual ? fromISO : ""}
          />
          {state.error ? (
            <p className="text-sm text-destructive">{state.error}</p>
          ) : null}
          <div className="flex justify-end">
            <Button type="submit" disabled={pending}>
              {pending ? "Salvando…" : "Salvar"}
            </Button>
          </div>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
