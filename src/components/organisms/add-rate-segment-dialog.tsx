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
import { SelectField } from "@/components/molecules/select-field";
import { addRateSegmentAction } from "@/app/gestao/locacoes/actions";
import { formatCalendarDate, formatCurrency } from "@/lib/format";
import { nextDueDay } from "@/core/shared/business-day";
import { ratePeriodSuffix } from "@/lib/labels";
import type { ActionState } from "@/lib/action-result";

const PERIODS = ["DAILY", "WEEKLY", "MONTHLY"] as const;
const PERIOD_OPTIONS = PERIODS.map((p) => ({
  value: p,
  label: `por ${ratePeriodSuffix(p)}`,
}));

const DAY_MS = 86_400_000;
const parse = (iso: string) => new Date(`${iso}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Fim do 1º ciclo começado em `start` (sem pular dias — é só a prévia). */
function cycleEnd(start: Date, period: string): Date {
  if (period === "WEEKLY") return new Date(start.getTime() + 6 * DAY_MS);
  if (period === "MONTHLY") {
    const next = new Date(
      Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, start.getUTCDate()),
    );
    return new Date(next.getTime() - DAY_MS);
  }
  return start;
}

/**
 * Prévia da troca de periodicidade, do jeito que a cobrança automática faz:
 * a série nova começa no primeiro dia ainda não cobrado (ou na data escolhida,
 * se depois — aí o pedaço do ciclo velho sai proporcional), e o que já venceu
 * desde então sai na hora (acerto).
 */
function transitionPreview(input: {
  from: string;
  period: string;
  firstUncovered: string;
  timing: "CYCLE_START" | "CYCLE_END";
  today: string;
}) {
  const start = input.from > input.firstUncovered ? input.from : input.firstUncovered;
  let s = parse(start);
  const today = parse(input.today);
  const nominalOf = (cs: Date) =>
    input.timing === "CYCLE_START" ? cs : cycleEnd(cs, input.period);
  // Fora da diária, domingo/feriado empurra só o vencimento (como no ciclo).
  const dueOf = (cs: Date) =>
    input.period === "DAILY" ? nominalOf(cs) : nextDueDay(nominalOf(cs));
  const firstNominal = nominalOf(s);
  const firstDue = dueOf(s);
  let catchUp = 0;
  for (let i = 0; i < 400; i += 1) {
    if (dueOf(s) >= today) break;
    catchUp += 1;
    s = new Date(cycleEnd(s, input.period).getTime() + DAY_MS);
  }
  return {
    start,
    firstDue: iso(firstDue),
    shiftedFrom: firstDue.getTime() !== firstNominal.getTime() ? iso(firstNominal) : null,
    catchUp,
    partialFrom: input.from > input.firstUncovered ? input.firstUncovered : null,
  };
}

/**
 * Novo valor da locação a partir de uma data. O operador digita como fala
 * ("450 por semana", "1.800 por mês", "145 por semana de débito") — a conta por
 * dia é do sistema. Cada dia usa o valor vigente nele, então nada antes da
 * data muda.
 */
export function AddRateSegmentDialog({
  rentalId,
  current,
  minFrom,
  today,
  firstUncovered,
  timing,
  autoBilling,
}: {
  rentalId: string;
  current: {
    rate: number;
    ratePeriod: string;
    debtShare: number;
    debtSharePeriod: string;
  };
  /** yyyy-mm-dd: o novo trecho tem que começar depois do último. */
  minFrom: string;
  /** yyyy-mm-dd em Brasília. */
  today: string;
  /** yyyy-mm-dd: primeiro dia ainda não coberto pela última cobrança. */
  firstUncovered: string;
  timing: "CYCLE_START" | "CYCLE_END";
  autoBilling: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState("");
  const [rate, setRate] = useState(current.rate);
  const [period, setPeriod] = useState(current.ratePeriod);
  const [share, setShare] = useState(current.debtShare);
  const [sharePeriod, setSharePeriod] = useState(
    current.debtShare > 0 ? current.debtSharePeriod : current.ratePeriod,
  );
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

  const periodChanged = period !== current.ratePeriod;
  const canSuggest = firstUncovered > minFrom;
  const preview =
    from && periodChanged
      ? transitionPreview({ from, period, firstUncovered, timing, today })
      : null;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          Alterar valores
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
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
            min={iso(new Date(parse(minFrom).getTime() + DAY_MS))}
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
          {canSuggest && from !== firstUncovered ? (
            <Button
              type="button"
              variant="link"
              size="sm"
              className="-mt-2 h-auto p-0 text-xs"
              onClick={() => setFrom(firstUncovered)}
            >
              Usar {formatCalendarDate(firstUncovered)} — primeiro dia ainda
              não cobrado
            </Button>
          ) : null}

          <div className="grid grid-cols-[1fr_auto] items-end gap-2">
            <MoneyField
              label="Valor (R$)"
              name="rate"
              required
              defaultValue={current.rate}
              onValueChange={setRate}
            />
            <SelectField
              label="Período"
              name="ratePeriod"
              value={period}
              onValueChange={setPeriod}
              options={PERIOD_OPTIONS}
            />
          </div>

          <div className="grid grid-cols-[1fr_auto] items-end gap-2">
            <MoneyField
              label="Parte para débitos (R$, opcional)"
              name="debtShare"
              defaultValue={current.debtShare || null}
              onValueChange={setShare}
            />
            <SelectField
              label="Período"
              name="debtSharePeriod"
              value={sharePeriod}
              onValueChange={setSharePeriod}
              options={PERIOD_OPTIONS}
            />
          </div>
          {share > 0 && rate > 0 ? (
            <p className="text-xs text-muted-foreground">
              De {formatCurrency(rate)} por {ratePeriodSuffix(period)},{" "}
              {formatCurrency(share)} por {ratePeriodSuffix(sharePeriod)} abatem
              débito do cliente.
            </p>
          ) : null}

          {preview ? (
            <div className="space-y-1 rounded-md border p-3 text-sm">
              <p>
                A cobrança passa a ser por {ratePeriodSuffix(period)}, contando
                de {formatCalendarDate(preview.start)}: a primeira vence em{" "}
                <strong>{formatCalendarDate(preview.firstDue)}</strong>.
              </p>
              {preview.shiftedFrom ? (
                <p className="text-muted-foreground">
                  {formatCalendarDate(preview.shiftedFrom)} cai em domingo ou
                  feriado; o vencimento passa para o próximo dia útil, e o ciclo
                  seguinte continua contando de{" "}
                  {formatCalendarDate(preview.shiftedFrom)}.
                </p>
              ) : null}
              {preview.partialFrom ? (
                <p className="text-muted-foreground">
                  De {formatCalendarDate(preview.partialFrom)} até a véspera,
                  segue o valor atual, cobrado proporcional.
                </p>
              ) : null}
              {preview.catchUp > 0 ? (
                <p className="text-warning-foreground">
                  {preview.catchUp} cobrança(s) desde{" "}
                  {formatCalendarDate(preview.start)} já venceram
                  {autoBilling
                    ? " e saem na hora, ao salvar."
                    : " — a cobrança automática está desligada, emita à mão."}
                </p>
              ) : null}
            </div>
          ) : from && from < today ? (
            <p className="text-sm text-warning-foreground">
              Data no passado: a conta é refeita de {formatCalendarDate(from)} até
              hoje com estes valores.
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
