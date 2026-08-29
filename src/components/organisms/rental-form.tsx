"use client";

import { useActionState, useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/atoms/button";
import { Checkbox } from "@/components/atoms/checkbox";
import { Input } from "@/components/atoms/input";
import { Textarea } from "@/components/atoms/textarea";
import { InputField } from "@/components/molecules/input-field";
import { SelectField, type SelectOption } from "@/components/molecules/select-field";
import { FormField } from "@/components/molecules/form-field";
import {
  cautionTypeLabel,
  paymentMethodLabel,
  ratePeriodLabel,
  rentalStatusLabel,
  WEEKDAY_LABELS,
} from "@/lib/labels";
import { RATE_PERIODS } from "@/core/vehicles/vehicle.entity";
import {
  CAUTION_TYPES,
  PAYMENT_METHODS,
  RENTAL_STATUSES,
  type Rental,
} from "@/core/rentals/rental.entity";
import type { ActionState } from "@/lib/action-result";

const NONE = "none";
const noneOption: SelectOption = { value: NONE, label: "—" };

interface InstallmentRow {
  id: string;
  label: string;
  amount: string;
  dueDate: string;
}

function dateValue(date: Date | null | undefined): string {
  return date ? new Date(date).toISOString().slice(0, 10) : "";
}

export function RentalForm({
  action,
  customerOptions,
  vehicleOptions,
  rental,
  mode,
  submitLabel = "Salvar",
}: {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  customerOptions: SelectOption[];
  vehicleOptions: SelectOption[];
  rental?: Rental;
  mode: "create" | "edit";
  submitLabel?: string;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    action,
    {},
  );

  const [cautionType, setCautionType] = useState<string>(
    rental?.cautionType ?? NONE,
  );
  const [installments, setInstallments] = useState<InstallmentRow[]>(
    (rental?.cautionInstallments ?? []).map((it) => ({
      id: crypto.randomUUID(),
      label: it.label,
      amount: String(it.amount),
      dueDate: it.dueDate,
    })),
  );

  function addInstallment() {
    setInstallments((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        label: prev.length === 0 ? "Entrada" : `${prev.length + 1}ª parcela`,
        amount: "",
        dueDate: "",
      },
    ]);
  }
  function updateInstallment(id: string, patch: Partial<InstallmentRow>) {
    setInstallments((prev) =>
      prev.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    );
  }
  function removeInstallment(id: string) {
    setInstallments((prev) => prev.filter((r) => r.id !== id));
  }

  const installmentsJson = JSON.stringify(
    installments
      .filter((r) => r.label || r.amount || r.dueDate)
      .map((r) => ({ label: r.label, amount: r.amount, dueDate: r.dueDate })),
  );

  const ratePeriodOptions = RATE_PERIODS.map((p) => ({
    value: p,
    label: ratePeriodLabel(p),
  }));
  const paymentMethodOptions: SelectOption[] = [
    noneOption,
    ...PAYMENT_METHODS.map((m) => ({ value: m, label: paymentMethodLabel(m) })),
  ];
  const weekdayOptions: SelectOption[] = [
    noneOption,
    ...WEEKDAY_LABELS.map((label, i) => ({ value: String(i), label })),
  ];
  const cautionOptions: SelectOption[] = [
    noneOption,
    ...CAUTION_TYPES.map((c) => ({ value: c, label: cautionTypeLabel(c) })),
  ];
  const statusOptions = RENTAL_STATUSES.map((s) => ({
    value: s,
    label: rentalStatusLabel(s),
  }));

  return (
    <form action={formAction} className="space-y-8">
      {rental ? (
        <input type="hidden" name="rentalId" value={rental.id} />
      ) : null}

      <section className="space-y-4">
        <h2 className="text-sm font-semibold text-muted-foreground">
          Cliente e veículo
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <SelectField
            label="Cliente"
            name="customerId"
            placeholder="Selecione o cliente"
            defaultValue={rental?.customer.id}
            options={customerOptions}
          />
          <SelectField
            label="Veículo"
            name="vehicleId"
            placeholder="Selecione o veículo"
            defaultValue={rental?.vehicle.id}
            options={vehicleOptions}
          />
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-sm font-semibold text-muted-foreground">
          Período e valores
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <InputField
            label="Início"
            name="startDate"
            type="date"
            required
            defaultValue={dateValue(rental?.startDate)}
          />
          <InputField
            label="Fim (opcional)"
            name="endDate"
            type="date"
            defaultValue={dateValue(rental?.endDate)}
          />
          <div className="hidden lg:block" />
          <InputField
            label="Valor"
            name="rate"
            type="number"
            step="0.01"
            min="0"
            required
            inputMode="decimal"
            defaultValue={rental ? String(rental.rate) : ""}
          />
          <SelectField
            label="Periodicidade"
            name="ratePeriod"
            defaultValue={rental?.ratePeriod ?? "WEEKLY"}
            options={ratePeriodOptions}
          />
          <div />
          <SelectField
            label="Forma de pagamento"
            name="paymentMethod"
            defaultValue={rental?.paymentMethod ?? NONE}
            options={paymentMethodOptions}
          />
          <SelectField
            label="Dia de cobrança"
            name="paymentWeekday"
            defaultValue={
              rental?.paymentWeekday != null
                ? String(rental.paymentWeekday)
                : NONE
            }
            options={weekdayOptions}
          />
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-sm font-semibold text-muted-foreground">Caução</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <SelectField
            label="Tipo de caução"
            name="cautionType"
            value={cautionType}
            onValueChange={setCautionType}
            options={cautionOptions}
          />
          {cautionType !== NONE ? (
            <InputField
              label="Valor total da caução"
              name="cautionTotal"
              type="number"
              step="0.01"
              min="0"
              inputMode="decimal"
              defaultValue={
                rental?.cautionTotal != null ? String(rental.cautionTotal) : ""
              }
            />
          ) : null}
        </div>

        {cautionType === "WEEKLY" ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <InputField
              label="Valor da parcela semanal"
              name="cautionInstallmentValue"
              type="number"
              step="0.01"
              min="0"
              inputMode="decimal"
              defaultValue={
                rental?.cautionInstallmentValue != null
                  ? String(rental.cautionInstallmentValue)
                  : ""
              }
            />
            <SelectField
              label="Dia da semana"
              name="cautionWeekday"
              defaultValue={
                rental?.cautionWeekday != null
                  ? String(rental.cautionWeekday)
                  : NONE
              }
              options={weekdayOptions}
            />
          </div>
        ) : null}

        {cautionType === "INSTALLMENTS" ? (
          <div className="space-y-3">
            <input
              type="hidden"
              name="cautionInstallments"
              value={installmentsJson}
            />
            {installments.map((row) => (
              <div
                key={row.id}
                className="flex flex-wrap items-end gap-2 rounded-lg border p-3"
              >
                <div className="min-w-40 flex-1">
                  <span className="mb-1 block text-xs text-muted-foreground">
                    Descrição
                  </span>
                  <Input
                    value={row.label}
                    placeholder="Entrada, 2ª parcela…"
                    onChange={(e) =>
                      updateInstallment(row.id, { label: e.target.value })
                    }
                  />
                </div>
                <div className="w-32">
                  <span className="mb-1 block text-xs text-muted-foreground">
                    Valor
                  </span>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    inputMode="decimal"
                    value={row.amount}
                    onChange={(e) =>
                      updateInstallment(row.id, { amount: e.target.value })
                    }
                  />
                </div>
                <div className="w-40">
                  <span className="mb-1 block text-xs text-muted-foreground">
                    Vencimento
                  </span>
                  <Input
                    type="date"
                    value={row.dueDate}
                    onChange={(e) =>
                      updateInstallment(row.id, { dueDate: e.target.value })
                    }
                  />
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  title="Remover parcela"
                  onClick={() => removeInstallment(row.id)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={addInstallment}
            >
              + Adicionar parcela
            </Button>
          </div>
        ) : null}
      </section>

      <section className="space-y-4">
        <FormField label="Observações">
          <Textarea
            name="notes"
            rows={3}
            defaultValue={rental?.notes ?? ""}
            placeholder="Anotações internas sobre a locação"
          />
        </FormField>
      </section>

      {mode === "create" ? (
        <section className="space-y-4 rounded-lg border border-dashed p-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <SelectField
              label="Status inicial"
              name="status"
              defaultValue="DRAFT"
              options={statusOptions}
            />
          </div>
          <label className="flex items-start gap-3 text-sm">
            <Checkbox name="retroactive" className="mt-0.5" />
            <span>
              <span className="font-medium">Cadastro retroativo (histórico)</span>
              <span className="block text-xs text-muted-foreground">
                Locação feita antes do sistema — não gera contrato nem cobrança
                automaticamente.
              </span>
            </span>
          </label>
        </section>
      ) : null}

      {state.error ? (
        <p className="text-sm text-destructive">{state.error}</p>
      ) : null}

      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando…" : submitLabel}
        </Button>
      </div>
    </form>
  );
}
