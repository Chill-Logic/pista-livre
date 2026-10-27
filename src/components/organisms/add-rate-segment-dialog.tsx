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
import { addRateSegmentAction } from "@/app/gestao/locacoes/actions";
import { formatCalendarDate, formatCurrency } from "@/lib/format";
import type { ActionState } from "@/lib/action-result";

/** yyyy-mm-dd do dia seguinte (o trecho novo começa depois do último). */
function nextDay(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Novo valor da locação a partir de uma data: a diária e, dela, quanto por
 * semana é parcela de débito. Cada dia usa o valor vigente nele, então nada
 * antes da data muda. Data no passado recalcula daquele dia até hoje — a tela
 * avisa antes de salvar.
 */
export function AddRateSegmentDialog({
  rentalId,
  currentRate,
  currentDebtSharePerWeek,
  minFrom,
  today,
}: {
  rentalId: string;
  currentRate: number;
  currentDebtSharePerWeek: number;
  /** yyyy-mm-dd: o novo trecho tem que começar depois do último. */
  minFrom: string;
  /** yyyy-mm-dd em Brasília. */
  today: string;
}) {
  const [open, setOpen] = useState(false);
  // Sem padrão de propósito: "a partir de quando" é a decisão do diálogo, e
  // vir preenchido com hoje fez um débito retroativo nascer só daqui para a
  // frente (as diárias pagas antes ficaram como aluguel puro).
  const [from, setFrom] = useState("");
  const [rate, setRate] = useState(currentRate);
  const [share, setShare] = useState(currentDebtSharePerWeek);
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    addRateSegmentAction,
    {},
  );
  const router = useRouter();

  useEffect(() => {
    if (state.ok) {
      setOpen(false);
      router.refresh();
    }
  }, [state, router]);

  const perDay = share / 7;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          Alterar valores
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Alterar valores</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          Vale a partir da data escolhida. Os dias antes dela continuam com o
          valor que tinham.
        </p>
        <ActionForm action={formAction} className="space-y-4">
          <input type="hidden" name="rentalId" value={rentalId} />
          <InputField
            label="A partir de"
            name="from"
            type="date"
            required
            min={nextDay(minFrom)}
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
          <p className="-mt-2 text-xs text-muted-foreground">
            Débito que já vinha sendo pago? Use o dia em que começou a abater.
          </p>
          <MoneyField
            label="Diária (R$)"
            name="rate"
            required
            defaultValue={currentRate}
            onValueChange={setRate}
          />
          <MoneyField
            label="Parte para débitos, por semana (R$)"
            name="debtSharePerWeek"
            defaultValue={currentDebtSharePerWeek || null}
            onValueChange={setShare}
          />
          {share > 0 ? (
            <p className="text-xs text-muted-foreground">
              {formatCurrency(perDay)} de cada diária abate débito; os primeiros{" "}
              {formatCurrency(Math.max(0, rate - perDay))} são aluguel.
            </p>
          ) : null}
          {from && from < today ? (
            <p className="text-sm text-warning-foreground">
              Data no passado: a conta é refeita de{" "}
              {formatCalendarDate(from)} até hoje com estes valores.
            </p>
          ) : null}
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
