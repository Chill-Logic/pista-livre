"use client";

import { useActionState } from "react";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import { Checkbox } from "@/components/atoms/checkbox";
import { Input } from "@/components/atoms/input";
import { InputField } from "@/components/molecules/input-field";
import { MoneyField } from "@/components/molecules/money-field";
import { ConfirmActionButton } from "@/components/molecules/confirm-action-button";
import type { Financing } from "@/core/financings/financing.entity";
import type { ActionState } from "@/lib/action-result";
import {
  createFinancingAction,
  updateFinancingAction,
  deleteFinancingAction,
} from "@/app/gestao/veiculos/vehicle-costs-actions";

function FinancingRow({
  vehicleId,
  f,
}: {
  vehicleId: string;
  f: Financing;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(
    updateFinancingAction,
    {},
  );
  return (
    <li className="rounded-lg border p-3">
      <ActionForm action={action} className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="financingId" value={f.id} />
        <input type="hidden" name="vehicleId" value={vehicleId} />
        <div className="min-w-40 flex-1">
          <InputField label="Descrição" name="label" defaultValue={f.label ?? ""} />
        </div>
        <div className="w-32">
          <MoneyField
            label="Parcela (R$/mês)"
            name="monthlyAmount"
            defaultValue={f.monthlyAmount}
          />
        </div>
        <div className="w-28">
          <label className="space-y-1">
            <span className="text-xs text-muted-foreground">Parcelas rest.</span>
            <Input
              type="number"
              min="0"
              name="remainingInstallments"
              defaultValue={f.remainingInstallments}
            />
          </label>
        </div>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <Checkbox name="active" defaultChecked={f.active} />
          Ativo
        </label>
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "…" : "Salvar"}
        </Button>
        <ConfirmActionButton
          action={deleteFinancingAction}
          hidden={{ financingId: f.id, vehicleId }}
          title="Excluir financiamento?"
        />
        {state.error ? (
          <p className="w-full text-sm text-destructive">{state.error}</p>
        ) : null}
      </ActionForm>
    </li>
  );
}

export function VehicleFinancings({
  vehicleId,
  financings,
}: {
  vehicleId: string;
  financings: Financing[];
}) {
  const [addState, addAction, adding] = useActionState<ActionState, FormData>(
    createFinancingAction,
    {},
  );

  return (
    <div className="space-y-4">
      {financings.length > 0 ? (
        <ul className="space-y-2">
          {financings.map((f) => (
            <FinancingRow key={f.id} vehicleId={vehicleId} f={f} />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">
          Nenhum financiamento cadastrado.
        </p>
      )}

      <ActionForm
        action={addAction}
        className="flex flex-wrap items-end gap-3 rounded-lg border border-dashed p-3"
      >
        <input type="hidden" name="vehicleId" value={vehicleId} />
        <div className="min-w-40 flex-1">
          <InputField label="Descrição" name="label" placeholder="Ex.: Banco X" />
        </div>
        <div className="w-32">
          <MoneyField label="Parcela (R$/mês)" name="monthlyAmount" />
        </div>
        <div className="w-28">
          <label className="space-y-1">
            <span className="text-xs text-muted-foreground">Parcelas rest.</span>
            <Input
              type="number"
              min="0"
              name="remainingInstallments"
              defaultValue={0}
            />
          </label>
        </div>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <Checkbox name="active" defaultChecked />
          Ativo
        </label>
        <Button type="submit" size="sm" disabled={adding}>
          {adding ? "Adicionando…" : "Adicionar"}
        </Button>
        {addState.error ? (
          <p className="w-full text-sm text-destructive">{addState.error}</p>
        ) : null}
      </ActionForm>
    </div>
  );
}
