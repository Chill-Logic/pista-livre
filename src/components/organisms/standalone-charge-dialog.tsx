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
import {
  CustomerCombobox,
  type CustomerOption,
} from "@/components/molecules/customer-combobox";
import { InputField } from "@/components/molecules/input-field";
import { SelectField } from "@/components/molecules/select-field";
import {
  rentalSelectOptions,
  type RentalOption,
} from "@/components/molecules/rental-status-badge";
import { MoneyField } from "@/components/molecules/money-field";
import { FormField } from "@/components/molecules/form-field";
import { Checkbox } from "@/components/atoms/checkbox";
import { Textarea } from "@/components/atoms/textarea";
import { InstallmentComposer } from "@/components/organisms/installment-composer";
import {
  DEFAULT_FINE_PERCENT,
  DEFAULT_INTEREST_PERCENT,
} from "@/core/payments/payment.entity";
import type { InstallmentPlanItem } from "@/core/payments/installment-plan";
import { paymentMethodLabel } from "@/lib/labels";
import { formatCurrency } from "@/lib/format";
import { createStandaloneChargeAction } from "@/app/gestao/financeiro/actions";
import type { ActionState } from "@/lib/action-result";

const PURPOSES = [
  { value: "RENT", label: "Aluguel" },
  { value: "CAUTION", label: "Caução" },
  { value: "DAMAGES", label: "Avarias e danos" },
  { value: "SETTLEMENT", label: "Acerto de contas" },
  { value: "CLAIM", label: "Sinistro" },
  { value: "OTHER", label: "Outro" },
];
const METHODS = ["PIX", "BOLETO"] as const;
const NO_RENTAL = "none";

/** Emit a charge from the Financeiro screen: customer required, rental optional. */
export function StandaloneChargeDialog({
  customers,
  rentalsByCustomer,
}: {
  customers: CustomerOption[];
  rentalsByCustomer: Record<string, RentalOption[]>;
}) {
  const [open, setOpen] = useState(false);
  const [customerId, setCustomerId] = useState("");
  const [rentalId, setRentalId] = useState(NO_RENTAL);
  const [purpose, setPurpose] = useState("OTHER");
  const [parcelado, setParcelado] = useState(false);
  const [instItems, setInstItems] = useState<InstallmentPlanItem[]>([]);
  const router = useRouter();
  const [state, dispatch, pending] = useActionState<ActionState, FormData>(
    createStandaloneChargeAction,
    {},
  );

  useEffect(() => {
    if (state.ok) {
      setOpen(false);
      router.refresh();
    }
  }, [state.ok, router]);

  const rentals = useMemo(
    () => (customerId ? (rentalsByCustomer[customerId] ?? []) : []),
    [customerId, rentalsByCustomer],
  );

  const instTotal = instItems.reduce((sum, i) => sum + i.amount, 0);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>Emitir cobrança</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Emitir cobrança</DialogTitle>
        </DialogHeader>

        <ActionForm action={dispatch} className="space-y-4">
          <input type="hidden" name="customerId" value={customerId} />
          <input
            type="hidden"
            name="rentalId"
            value={rentalId === NO_RENTAL ? "" : rentalId}
          />
          <input type="hidden" name="purpose" value={purpose} />
          <input
            type="hidden"
            name="parcelado"
            value={parcelado ? "1" : ""}
          />

          <CustomerCombobox
            label="Cliente"
            options={customers}
            value={customerId}
            onChange={(id) => {
              setCustomerId(id);
              setRentalId(NO_RENTAL);
            }}
          />

          <SelectField
            label="Locação (opcional)"
            value={rentalId}
            onValueChange={setRentalId}
            options={[
              { value: NO_RENTAL, label: "Sem locação" },
              ...rentalSelectOptions(rentals),
            ]}
          />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <SelectField
              label="Finalidade"
              value={purpose}
              onValueChange={setPurpose}
              options={PURPOSES}
            />
            <SelectField
              label="Forma"
              name="method"
              defaultValue="PIX"
              options={METHODS.map((m) => ({
                value: m,
                label: paymentMethodLabel(m),
              }))}
            />
          </div>

          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={parcelado}
              onChange={(e) => setParcelado(e.target.checked)}
            />
            Parcelar em várias vezes
          </label>

          {parcelado ? (
            <InstallmentComposer onItemsChange={setInstItems} />
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <MoneyField label="Valor (R$)" name="amount" required />
              <InputField label="Vencimento" name="dueDate" type="date" required />
            </div>
          )}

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

          <FormField
            label={
              purpose === "OTHER"
                ? "Descrição"
                : "Descrição (opcional — sobrescreve a padrão)"
            }
          >
            <Textarea
              name="description"
              rows={2}
              placeholder={
                purpose === "OTHER"
                  ? "Ex.: taxa de limpeza"
                  : "Deixe em branco para a descrição padrão da locação"
              }
            />
          </FormField>

          {state.error ? (
            <p className="text-sm text-destructive">{state.error}</p>
          ) : null}

          <div className="flex justify-end">
            <Button
              type="submit"
              disabled={pending || (parcelado && instItems.length === 0)}
            >
              {pending
                ? "Emitindo…"
                : parcelado
                  ? `Emitir ${instItems.length} parcela${instItems.length === 1 ? "" : "s"} (${formatCurrency(instTotal)})`
                  : "Emitir cobrança"}
            </Button>
          </div>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
