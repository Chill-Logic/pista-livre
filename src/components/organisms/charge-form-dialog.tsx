"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";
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
import { InstallmentComposer } from "@/components/organisms/installment-composer";
import {
  DEFAULT_FINE_PERCENT,
  DEFAULT_INTEREST_PERCENT,
  PAYMENT_PURPOSES,
  isSurchargeFreeCharge,
} from "@/core/payments/payment.entity";
import type { CautionChargePlanItem } from "@/core/rentals/caution-plan";
import type { InstallmentPlanItem } from "@/core/payments/installment-plan";
import { paymentMethodLabel, paymentPurposeLabel } from "@/lib/labels";
import { buildChargeDescription } from "@/lib/charge-description";
import { formatCurrency } from "@/lib/format";
import type { ActionState } from "@/lib/action-result";

type Action = (state: ActionState, fd: FormData) => Promise<ActionState>;

const METHODS = ["PIX", "BOLETO"] as const;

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
 * non-caução purpose can also be PARCELADA (N cobranças) via o InstallmentComposer.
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
  const [parcelado, setParcelado] = useState(false);
  const [instItems, setInstItems] = useState<InstallmentPlanItem[]>([]);
  const router = useRouter();
  // Confirmação de "já existe cobrança de aluguel para o dia" (o botão marca).
  const confirmDupRef = useRef<HTMLInputElement>(null);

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

  // Multa/juros aplicados após o vencimento — default da casa, editável. O
  // aluguel da diária não tem (o servidor zera de qualquer jeito).
  const fineInterestFields = isSurchargeFreeCharge(
    purpose,
    context.ratePeriod,
  ) ? (
    <p className="text-xs text-muted-foreground">
      Aluguel na diária não tem multa nem juros.
    </p>
  ) : (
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

                <SelectField
                  label="Forma"
                  name="method"
                  defaultValue="PIX"
                  options={methodOptions}
                />
                <InstallmentComposer onItemsChange={setInstItems} />
                {fineInterestFields}
                {descriptionField}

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
                  {purpose === "RENT" ? (
                    <InputField
                      label="Referente a (se for de outro dia)"
                      name="referenceDate"
                      type="date"
                      title="Ex.: a diária do feriado regerada para vencer no dia seguinte"
                    />
                  ) : null}
                </div>
                <input ref={confirmDupRef} type="hidden" name="confirmDuplicate" value="" />

                {fineInterestFields}
                {descriptionField}

                {chargeState.error ? (
                  <p className="text-sm text-destructive">{chargeState.error}</p>
                ) : null}
                {chargeState.confirm ? (
                  <p className="rounded-md bg-warning p-3 text-sm text-warning-foreground">
                    {chargeState.confirm}
                  </p>
                ) : null}

                <div className="flex justify-end gap-2">
                  {chargeState.confirm ? (
                    <Button
                      type="submit"
                      variant="outline"
                      disabled={chargePending}
                      onClick={() => {
                        if (confirmDupRef.current) confirmDupRef.current.value = "1";
                      }}
                    >
                      Emitir mesmo assim
                    </Button>
                  ) : null}
                  <Button
                    type="submit"
                    disabled={chargePending}
                    onClick={() => {
                      if (confirmDupRef.current) confirmDupRef.current.value = "";
                    }}
                  >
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
