"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil } from "lucide-react";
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
import { CUSTOMER_DEBT_ORIGINS } from "@/core/customer-debts/customer-debt.entity";
import { todayISOInBrasilia } from "@/core/shared/date";
import { customerDebtOriginLabel } from "@/lib/labels";
import {
  saveCustomerDebtAction,
  type CustomerDebtState,
} from "@/app/gestao/clientes/debt-actions";

export interface CustomerDebtFormValues {
  id: string;
  origin: string;
  description: string | null;
  amount: number;
  /** yyyy-mm-dd */
  incurredAt: string;
  /** yyyy-mm-dd */
  startsAt: string;
  notes: string | null;
}

/**
 * Registrar (ou editar) um débito do cliente com a gente. Quanto ele já pagou
 * não se digita: sai da parte da diária para débito e dos pagamentos diretos.
 */
export function CustomerDebtDialog({
  customerId,
  debt,
}: {
  customerId: string;
  /** Presente = editar. */
  debt?: CustomerDebtFormValues;
}) {
  const [open, setOpen] = useState(false);
  const today = useState(() => todayISOInBrasilia())[0];
  const [state, formAction, pending] = useActionState<CustomerDebtState, FormData>(
    saveCustomerDebtAction,
    {},
  );
  const router = useRouter();

  useEffect(() => {
    if (state.ok) {
      setOpen(false);
      router.refresh();
    }
  }, [state, router]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {debt ? (
          <Button
            variant="ghost"
            size="icon"
            title="Editar débito"
            className="text-muted-foreground hover:text-primary"
          >
            <Pencil className="h-4 w-4" />
          </Button>
        ) : (
          <Button size="sm">Registrar débito</Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{debt ? "Editar débito" : "Registrar débito"}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          O que o cliente deve à locadora. Ele paga com a parte da diária
          separada para débitos (em Valores da diária, na locação) ou à vista.
        </p>
        <ActionForm action={formAction} className="space-y-4">
          <input type="hidden" name="customerId" value={customerId} />
          <input type="hidden" name="debtId" value={debt?.id ?? ""} />
          <SelectField
            label="Origem"
            name="origin"
            defaultValue={debt?.origin ?? "CLAIM"}
            options={CUSTOMER_DEBT_ORIGINS.map((o) => ({
              value: o,
              label: customerDebtOriginLabel(o),
            }))}
          />
          <InputField
            label="Descrição (aparece para o cliente)"
            name="description"
            placeholder="Ex.: conserto da carenagem"
            defaultValue={debt?.description ?? ""}
          />
          <MoneyField
            label="Valor total (R$)"
            name="amount"
            required
            defaultValue={debt?.amount}
          />
          <div className="grid grid-cols-2 gap-3">
            <InputField
              label="Dia do fato"
              name="incurredAt"
              type="date"
              required
              defaultValue={debt?.incurredAt ?? today}
            />
            <InputField
              label="Abate a partir de"
              name="startsAt"
              type="date"
              required
              defaultValue={debt?.startsAt ?? today}
            />
          </div>
          <InputField
            label="Observação interna (opcional)"
            name="notes"
            defaultValue={debt?.notes ?? ""}
          />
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
