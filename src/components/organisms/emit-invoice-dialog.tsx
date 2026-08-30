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
import { SelectField } from "@/components/molecules/select-field";
import { MoneyField } from "@/components/molecules/money-field";
import { FormField } from "@/components/molecules/form-field";
import { paymentPurposeLabel } from "@/lib/labels";
import { buildChargeDescription } from "@/lib/charge-description";
import { formatCurrency } from "@/lib/format";
import type { ActionState } from "@/lib/action-result";

type Action = (state: ActionState, fd: FormData) => Promise<ActionState>;

export interface InvoiceContext {
  code: string;
  ratePeriod: string;
  vehicle: { brand: string; model: string; year: number; plate: string };
}

/**
 * Emit a fiscal invoice (NFS-e). Like the charge dialog: pick the finalidade,
 * the description follows our standard pattern (read-only), and the value is
 * pre-computed from the period's charges (aluguel = the chosen month's rent;
 * caução = the caução charges) — editable before emitting.
 */
export function EmitInvoiceDialog({
  rentalId,
  context,
  rentMonths,
  cautionSum,
  action,
}: {
  rentalId: string;
  context: InvoiceContext;
  rentMonths: { key: string; label: string; sum: number }[];
  cautionSum: number;
  action: Action;
}) {
  const [open, setOpen] = useState(false);
  const [purpose, setPurpose] = useState("RENT");
  const [monthKey, setMonthKey] = useState(rentMonths.at(-1)?.key ?? "");
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    action,
    {},
  );
  const router = useRouter();

  useEffect(() => {
    if (state.ok) {
      setOpen(false);
      router.refresh();
    }
  }, [state.ok, router]);

  const isRent = purpose === "RENT";
  const selectedMonth = rentMonths.find((m) => m.key === monthKey);
  const suggestedValue = isRent ? (selectedMonth?.sum ?? 0) : cautionSum;
  const competenceLabel =
    isRent && selectedMonth ? `Competência ${selectedMonth.label}` : null;

  const serviceDescription = buildChargeDescription({
    purpose,
    ratePeriod: context.ratePeriod,
    vehicle: context.vehicle,
    code: context.code,
    installmentLabel: competenceLabel,
  });

  const today = new Date().toISOString().slice(0, 10);
  const noRent = isRent && rentMonths.length === 0;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>Emitir NF</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Emitir nota fiscal</DialogTitle>
        </DialogHeader>

        <ActionForm action={formAction} className="space-y-4">
          <input type="hidden" name="rentalId" value={rentalId} />
          <input
            type="hidden"
            name="serviceDescription"
            value={serviceDescription}
          />

          <SelectField
            label="Finalidade"
            value={purpose}
            onValueChange={setPurpose}
            options={[
              { value: "RENT", label: paymentPurposeLabel("RENT") },
              { value: "CAUTION", label: paymentPurposeLabel("CAUTION") },
            ]}
          />

          {isRent ? (
            noRent ? (
              <p className="text-sm text-muted-foreground">
                Não há cobranças de aluguel nesta locação para faturar.
              </p>
            ) : (
              <SelectField
                label="Mês de competência"
                value={monthKey}
                onValueChange={setMonthKey}
                options={rentMonths.map((m) => ({
                  value: m.key,
                  label: `${m.label} — ${formatCurrency(m.sum)}`,
                }))}
              />
            )
          ) : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <MoneyField
              key={`${purpose}:${monthKey}`}
              label="Valor da NF (R$)"
              name="value"
              required
              defaultValue={suggestedValue}
            />
            <InputField
              label="Data de emissão"
              name="effectiveDate"
              type="date"
              required
              defaultValue={today}
            />
          </div>

          <FormField label="Descrição do serviço (automática)">
            <pre className="whitespace-pre-line rounded-md border bg-muted/30 p-3 font-sans text-sm">
              {serviceDescription}
            </pre>
          </FormField>

          {state.error ? (
            <p className="text-sm text-destructive">{state.error}</p>
          ) : null}

          <div className="flex justify-end">
            <Button type="submit" disabled={pending || noRent}>
              {pending ? "Emitindo…" : "Emitir NF"}
            </Button>
          </div>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
