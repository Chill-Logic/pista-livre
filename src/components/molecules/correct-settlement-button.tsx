"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarCog } from "lucide-react";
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
import { correctSettlementAction } from "@/app/gestao/financeiro/actions";
import type { ActionState } from "@/lib/action-result";

/**
 * Corrigir a baixa de uma cobrança manual já paga — data ou valor lançados
 * errado. Só existe para a cobrança fora do Asaas: a do gateway tem a baixa
 * lá como fonte da verdade.
 */
export function CorrectSettlementButton({
  paymentId,
  rentalId,
  customerId,
  paidValue,
  paidAt,
}: {
  paymentId: string;
  rentalId?: string | null;
  customerId?: string | null;
  paidValue: number;
  /** yyyy-mm-dd */
  paidAt: string;
}) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    correctSettlementAction,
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
          title="Corrigir recebimento"
          className="text-muted-foreground hover:text-primary"
        >
          <CalendarCog className="h-4 w-4" />
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Corrigir recebimento</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          Ajusta quanto e quando o cliente pagou. O valor e o vencimento
          originais não mudam — é a diferença entre eles que mede atraso e falta.
        </p>
        <ActionForm action={formAction} className="space-y-4">
          <input type="hidden" name="paymentId" value={paymentId} />
          <input type="hidden" name="rentalId" value={rentalId ?? ""} />
          <input type="hidden" name="customerId" value={customerId ?? ""} />
          <MoneyField
            label="Quanto foi pago (R$)"
            name="paidValue"
            required
            defaultValue={paidValue}
          />
          <InputField
            label="Quando foi pago"
            name="paidAt"
            type="date"
            required
            defaultValue={paidAt}
          />
          {state.error ? (
            <p className="text-sm text-destructive">{state.error}</p>
          ) : null}
          <div className="flex justify-end">
            <Button type="submit" disabled={pending}>
              {pending ? "Salvando…" : "Salvar correção"}
            </Button>
          </div>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
