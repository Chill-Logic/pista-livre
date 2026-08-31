"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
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
import { SelectField } from "@/components/molecules/select-field";
import { MoneyField } from "@/components/molecules/money-field";
import { FormField } from "@/components/molecules/form-field";
import { Checkbox } from "@/components/atoms/checkbox";
import { Input } from "@/components/atoms/input";
import { Textarea } from "@/components/atoms/textarea";
import {
  DEFAULT_FINE_PERCENT,
  DEFAULT_INTEREST_PERCENT,
  PAYMENT_PURPOSES,
} from "@/core/payments/payment.entity";
import type { CautionChargePlanItem } from "@/core/rentals/caution-plan";
import {
  INSTALLMENT_PERIODICITIES,
  planInstallments,
  type InstallmentPeriodicity,
  type InstallmentPlanItem,
} from "@/core/payments/installment-plan";
import { paymentMethodLabel, paymentPurposeLabel } from "@/lib/labels";
import { buildChargeDescription } from "@/lib/charge-description";
import { formatCalendarDate, formatCurrency } from "@/lib/format";
import type { ActionState } from "@/lib/action-result";

type Action = (state: ActionState, fd: FormData) => Promise<ActionState>;

const METHODS = ["PIX", "BOLETO"] as const;

const PERIODICITY_LABELS: Record<InstallmentPeriodicity, string> = {
  WEEKLY: "Semanal",
  BIWEEKLY: "Quinzenal",
  MONTHLY: "Mensal",
};

export interface ChargeContext {
  code: string;
  ratePeriod: string;
  rate: number;
  vehicle: { brand: string; model: string; year: number; plate: string };
}

/**
 * Emit a charge on a rental. The description follows a fixed, read-only pattern
 * (ALUGUEL/CAUÇÃO/… + veículo + placa + código). For caução it previews the
 * charges derived from the contract config and emits them all at once. Any
 * non-caução purpose can also be PARCELADA (N cobranças, uma por parcela) com
 * periodicidade semanal/quinzenal/mensal — ver installment-plan.ts.
 */
export function ChargeFormDialog({
  rentalId,
  context,
  cautionPlan,
  chargeAction,
  cautionAction,
  installmentAction,
}: {
  rentalId: string;
  context: ChargeContext;
  cautionPlan: CautionChargePlanItem[];
  chargeAction: Action;
  cautionAction: Action;
  installmentAction: Action;
}) {
  const [open, setOpen] = useState(false);
  const [purpose, setPurpose] = useState("RENT");
  const [cautionItems, setCautionItems] = useState(cautionPlan);
  const router = useRouter();

  // Parcelamento (finalidades não-caução).
  const [parcelado, setParcelado] = useState(false);
  const [count, setCount] = useState(2);
  const [periodicity, setPeriodicity] =
    useState<InstallmentPeriodicity>("WEEKLY");
  const [totalAmount, setTotalAmount] = useState(0);
  const [firstDue, setFirstDue] = useState("");
  const [instItems, setInstItems] = useState<InstallmentPlanItem[]>([]);

  const [chargeState, chargeDispatch, chargePending] = useActionState<
    ActionState,
    FormData
  >(chargeAction, {});
  const [cautionState, cautionDispatch, cautionPending] = useActionState<
    ActionState,
    FormData
  >(cautionAction, {});
  const [instState, instDispatch, instPending] = useActionState<
    ActionState,
    FormData
  >(installmentAction, {});

  useEffect(() => {
    if (chargeState.ok || cautionState.ok || instState.ok) {
      setOpen(false);
      router.refresh();
    }
  }, [chargeState.ok, cautionState.ok, instState.ok, router]);

  // Recomputa as parcelas quando os campos mudam (edições manuais de data são
  // descartadas ao mexer num dos drivers — comportamento previsível).
  useEffect(() => {
    if (!parcelado || !(totalAmount > 0) || !firstDue || count < 1) {
      setInstItems([]);
      return;
    }
    setInstItems(
      planInstallments({ total: totalAmount, count, periodicity, firstDueDate: firstDue }),
    );
  }, [parcelado, totalAmount, count, periodicity, firstDue]);

  const isCaution = purpose === "CAUTION";
  const isOther = purpose === "OTHER";

  const description = useMemo(
    () =>
      buildChargeDescription({
        purpose,
        ratePeriod: context.ratePeriod,
        vehicle: context.vehicle,
        code: context.code,
      }),
    [purpose, context],
  );

  const cautionTotal = cautionItems.reduce((sum, i) => sum + i.amount, 0);
  const instTotal = instItems.reduce((sum, i) => sum + i.amount, 0);

  const purposeSelect = (
    <SelectField
      label="Finalidade"
      value={purpose}
      onValueChange={setPurpose}
      options={PAYMENT_PURPOSES.map((p) => ({
        value: p,
        label: paymentPurposeLabel(p),
      }))}
    />
  );

  const methodOptions = METHODS.map((m) => ({
    value: m,
    label: paymentMethodLabel(m),
  }));

  // Multa/juros aplicados após o vencimento — default da casa, editável.
  const fineInterestFields = (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <InputField
        label="Multa (%)"
        name="finePercent"
        type="number"
        step="0.01"
        min="0"
        defaultValue={DEFAULT_FINE_PERCENT}
      />
      <InputField
        label="Juros (% ao mês)"
        name="interestPercent"
        type="number"
        step="0.01"
        min="0"
        defaultValue={DEFAULT_INTEREST_PERCENT}
      />
    </div>
  );

  const descriptionField = isOther ? (
    <FormField label="Descrição">
      <Textarea name="description" rows={3} placeholder="Descrição da cobrança" />
    </FormField>
  ) : (
    <FormField label="Descrição (automática)">
      <pre className="whitespace-pre-line rounded-md border bg-muted/30 p-3 font-sans text-sm">
        {description}
      </pre>
    </FormField>
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>Nova cobrança</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Nova cobrança</DialogTitle>
        </DialogHeader>

        {purposeSelect}

        {isCaution ? (
          <ActionForm action={cautionDispatch} className="space-y-4">
            <input type="hidden" name="rentalId" value={rentalId} />

            {cautionItems.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Esta locação não tem caução configurada. Edite a locação para
                definir o tipo/valor da caução.
              </p>
            ) : (
              <>
                <input
                  type="hidden"
                  name="items"
                  value={JSON.stringify(cautionItems)}
                />
                <SelectField
                  label="Forma"
                  name="method"
                  defaultValue="PIX"
                  options={methodOptions}
                />
                {fineInterestFields}
                <FormField
                  label={`Cobranças que serão criadas (${cautionItems.length})`}
                >
                  <ul className="divide-y divide-border rounded-lg border">
                    {cautionItems.map((item, i) => (
                      <li
                        key={i}
                        className="flex flex-wrap items-center justify-between gap-2 p-2.5 text-sm"
                      >
                        <span className="font-medium">{item.label}</span>
                        <div className="flex items-center gap-2">
                          <span className="text-muted-foreground">
                            {formatCurrency(item.amount)} · vence
                          </span>
                          <Input
                            type="date"
                            aria-label={`Vencimento de ${item.label}`}
                            className="h-8 w-auto"
                            value={item.dueDate}
                            onChange={(e) =>
                              setCautionItems((prev) =>
                                prev.map((it, j) =>
                                  j === i
                                    ? { ...it, dueDate: e.target.value }
                                    : it,
                                ),
                              )
                            }
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                </FormField>
              </>
            )}

            {cautionState.error ? (
              <p className="text-sm text-destructive">{cautionState.error}</p>
            ) : null}

            <div className="flex justify-end">
              <Button
                type="submit"
                disabled={cautionPending || cautionItems.length === 0}
              >
                {cautionPending
                  ? "Emitindo…"
                  : `Emitir caução (${formatCurrency(cautionTotal)})`}
              </Button>
            </div>
          </ActionForm>
        ) : (
          <div className="space-y-4">
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={parcelado}
                onChange={(e) => setParcelado(e.target.checked)}
              />
              Parcelar em várias vezes
            </label>

            {parcelado ? (
              <ActionForm action={instDispatch} className="space-y-4">
                <input type="hidden" name="rentalId" value={rentalId} />
                <input type="hidden" name="purpose" value={purpose} />
                <input
                  type="hidden"
                  name="items"
                  value={JSON.stringify(instItems)}
                />

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <SelectField
                    label="Forma"
                    name="method"
                    defaultValue="PIX"
                    options={methodOptions}
                  />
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
                    onValueChange={(v) =>
                      setPeriodicity(v as InstallmentPeriodicity)
                    }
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

                {fineInterestFields}
                {descriptionField}

                {instItems.length > 0 ? (
                  <FormField label={`Parcelas que serão criadas (${instItems.length})`}>
                    <p className="mb-1.5 text-xs text-muted-foreground">
                      {instItems.length}× de{" "}
                      {formatCurrency(instItems[0].amount)} ·{" "}
                      {PERIODICITY_LABELS[periodicity].toLowerCase()} ·{" "}
                      {formatCalendarDate(instItems[0].dueDate)} a{" "}
                      {formatCalendarDate(instItems[instItems.length - 1].dueDate)}
                    </p>
                    <ul className="max-h-44 divide-y divide-border overflow-y-auto rounded-lg border">
                      {instItems.map((item, i) => (
                        <li
                          key={i}
                          className="flex items-center justify-between gap-2 px-2.5 py-1 text-sm"
                        >
                          <span className="font-medium tabular-nums">
                            {item.label}
                          </span>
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
                                setInstItems((prev) =>
                                  prev.map((it, j) =>
                                    j === i
                                      ? { ...it, dueDate: e.target.value }
                                      : it,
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

                {instState.error ? (
                  <p className="text-sm text-destructive">{instState.error}</p>
                ) : null}

                <div className="flex justify-end">
                  <Button
                    type="submit"
                    disabled={instPending || instItems.length === 0}
                  >
                    {instPending
                      ? "Emitindo…"
                      : `Emitir ${instItems.length} parcela${instItems.length === 1 ? "" : "s"} (${formatCurrency(instTotal)})`}
                  </Button>
                </div>
              </ActionForm>
            ) : (
              <ActionForm action={chargeDispatch} className="space-y-4">
                <input type="hidden" name="rentalId" value={rentalId} />
                <input type="hidden" name="purpose" value={purpose} />

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <SelectField
                    label="Forma"
                    name="method"
                    defaultValue="PIX"
                    options={methodOptions}
                  />
                  <MoneyField
                    label="Valor (R$)"
                    name="amount"
                    required
                    defaultValue={purpose === "RENT" ? context.rate : undefined}
                  />
                  <InputField
                    label="Vencimento"
                    name="dueDate"
                    type="date"
                    required
                  />
                </div>

                {fineInterestFields}
                {descriptionField}

                {chargeState.error ? (
                  <p className="text-sm text-destructive">{chargeState.error}</p>
                ) : null}

                <div className="flex justify-end">
                  <Button type="submit" disabled={chargePending}>
                    {chargePending ? "Emitindo…" : "Emitir cobrança"}
                  </Button>
                </div>
              </ActionForm>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
