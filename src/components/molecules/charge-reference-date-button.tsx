"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock } from "lucide-react";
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
import { setChargeReferenceDateAction } from "@/app/gestao/locacoes/actions";
import type { ActionState } from "@/lib/action-result";

/**
 * "Referente a" de uma cobrança de aluguel: de que dia (semana/mês) ela é,
 * quando difere do vencimento — a diária do feriado regerada para vencer no
 * dia seguinte. Vale mesmo paga: é só nosso (o Asaas não conhece) e muda só
 * a qual vigência o pagamento pertence no extrato.
 */
export function ChargeReferenceDateButton({
  paymentId,
  rentalId,
  referenceDate,
  dueDate,
}: {
  paymentId: string;
  rentalId: string;
  /** yyyy-mm-dd, ou vazio = o próprio vencimento. */
  referenceDate: string;
  /** yyyy-mm-dd */
  dueDate: string;
}) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    setChargeReferenceDateAction,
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
          title="Referente a (de que dia é a cobrança)"
          className="text-muted-foreground hover:text-primary"
        >
          <CalendarClock className="h-4 w-4" />
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Referente a</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          De que dia é esta cobrança, quando não é o do vencimento (ex.: a
          diária do feriado que venceu no dia seguinte). Muda só o extrato do
          aluguel — nada é alterado no Asaas. Deixe igual ao vencimento para
          voltar ao normal.
        </p>
        <ActionForm action={formAction} className="space-y-4">
          <input type="hidden" name="paymentId" value={paymentId} />
          <input type="hidden" name="rentalId" value={rentalId} />
          <InputField
            label="Referente a"
            name="referenceDate"
            type="date"
            defaultValue={referenceDate || dueDate}
          />
          {state.error ? <p className="text-sm text-destructive">{state.error}</p> : null}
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
