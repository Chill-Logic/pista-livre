"use client";

import { useEffect, useState } from "react";
import { InputField } from "@/components/molecules/input-field";
import { SelectField } from "@/components/molecules/select-field";
import { MoneyField } from "@/components/molecules/money-field";
import { FormField } from "@/components/molecules/form-field";
import { Input } from "@/components/atoms/input";
import {
  INSTALLMENT_PERIODICITIES,
  planInstallments,
  type InstallmentPeriodicity,
  type InstallmentPlanItem,
} from "@/core/payments/installment-plan";
import { formatCalendarDate, formatCurrency } from "@/lib/format";

const PERIODICITY_LABELS: Record<InstallmentPeriodicity, string> = {
  WEEKLY: "Semanal",
  BIWEEKLY: "Quinzenal",
  MONTHLY: "Mensal",
};

/**
 * Campos de parcelamento reutilizáveis (valor total, nº de parcelas,
 * periodicidade, 1º vencimento) + preview editável de vencimentos. Gera N
 * cobranças independentes (uma por parcela) — usado em TODO lugar que emite
 * cobrança, pra não divergir. Renderiza o hidden `items` (JSON) pro form do pai
 * e reporta via `onItemsChange` pro pai controlar o botão de submit. Forma,
 * finalidade, multa/juros e descrição são responsabilidade do pai.
 */
export function InstallmentComposer({
  onItemsChange,
}: {
  onItemsChange?: (items: InstallmentPlanItem[]) => void;
}) {
  const [count, setCount] = useState(2);
  const [periodicity, setPeriodicity] =
    useState<InstallmentPeriodicity>("WEEKLY");
  const [totalAmount, setTotalAmount] = useState(0);
  const [firstDue, setFirstDue] = useState("");
  const [items, setItems] = useState<InstallmentPlanItem[]>([]);

  // Recomputa quando um driver muda (edições manuais de data são descartadas aí).
  useEffect(() => {
    if (!(totalAmount > 0) || !firstDue || count < 1) {
      setItems([]);
      return;
    }
    setItems(
      planInstallments({ total: totalAmount, count, periodicity, firstDueDate: firstDue }),
    );
  }, [totalAmount, count, periodicity, firstDue]);

  useEffect(() => {
    onItemsChange?.(items);
  }, [items, onItemsChange]);

  return (
    <>
      <input type="hidden" name="items" value={JSON.stringify(items)} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <MoneyField
          label="Valor total (R$)"
          name="totalAmount"
          required
          onValueChange={setTotalAmount}
        />
        <InputField
          label="Nº de parcelas"
          type="number"
          min={2}
          step={1}
          value={count}
          onChange={(e) => setCount(Number(e.target.value) || 0)}
        />
        <SelectField
          label="Periodicidade"
          value={periodicity}
          onValueChange={(v) => setPeriodicity(v as InstallmentPeriodicity)}
          options={INSTALLMENT_PERIODICITIES.map((p) => ({
            value: p,
            label: PERIODICITY_LABELS[p],
          }))}
        />
        <InputField
          label="1º vencimento"
          type="date"
          required
          value={firstDue}
          onChange={(e) => setFirstDue(e.target.value)}
        />
      </div>

      {items.length > 0 ? (
        <FormField label={`Parcelas que serão criadas (${items.length})`}>
          <p className="mb-1.5 text-xs text-muted-foreground">
            {items.length}× de {formatCurrency(items[0].amount)} ·{" "}
            {PERIODICITY_LABELS[periodicity].toLowerCase()} ·{" "}
            {formatCalendarDate(items[0].dueDate)} a{" "}
            {formatCalendarDate(items[items.length - 1].dueDate)}
          </p>
          <ul className="max-h-44 divide-y divide-border overflow-y-auto rounded-lg border">
            {items.map((item, i) => (
              <li
                key={i}
                className="flex items-center justify-between gap-2 px-2.5 py-1 text-sm"
              >
                <span className="font-medium tabular-nums">{item.label}</span>
                <div className="flex items-center gap-2">
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {formatCurrency(item.amount)}
                  </span>
                  <Input
                    type="date"
                    aria-label={`Vencimento de ${item.label}`}
                    className="h-7 w-[8.75rem]"
                    value={item.dueDate}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((it, j) =>
                          j === i ? { ...it, dueDate: e.target.value } : it,
                        ),
                      )
                    }
                  />
                </div>
              </li>
            ))}
          </ul>
        </FormField>
      ) : null}
    </>
  );
}
