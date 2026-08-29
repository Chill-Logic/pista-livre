"use client";

import { useActionState } from "react";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import { Checkbox } from "@/components/atoms/checkbox";
import { InputField } from "@/components/molecules/input-field";
import { SelectField } from "@/components/molecules/select-field";
import { MoneyField } from "@/components/molecules/money-field";
import { SUPPLIER_SCOPES, type Supplier } from "@/core/suppliers/supplier.entity";
import { supplierScopeLabel } from "@/lib/labels";
import type { ActionState } from "@/lib/action-result";

type Action = (state: ActionState, fd: FormData) => Promise<ActionState>;

export function SupplierForm({
  action,
  supplier,
}: {
  action: Action;
  supplier?: Supplier;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    action,
    {},
  );

  return (
    <ActionForm action={formAction} className="space-y-4">
      {supplier ? (
        <input type="hidden" name="supplierId" value={supplier.id} />
      ) : null}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <InputField
          label="Nome"
          name="name"
          required
          defaultValue={supplier?.name}
          placeholder="Ex.: Seguradora X, Contador…"
        />
        <SelectField
          label="Escopo"
          name="scope"
          defaultValue={supplier?.scope ?? "VEHICLE"}
          options={SUPPLIER_SCOPES.map((s) => ({
            value: s,
            label: supplierScopeLabel(s),
          }))}
        />
        <MoneyField
          label="Valor mensal (R$)"
          name="monthlyAmount"
          defaultValue={supplier?.monthlyAmount ?? null}
          required
        />
        <label className="flex items-center gap-2 pt-6 text-sm">
          <Checkbox name="active" defaultChecked={supplier?.active ?? true} />
          Ativo (entra nos custos)
        </label>
      </div>

      <p className="text-xs text-muted-foreground">
        <strong>Empresa</strong>: o valor mensal é o custo fixo da operação.{" "}
        <strong>Veículo</strong>: o valor é o basal ao vincular — o que conta é o
        valor por veículo (definido no vínculo).
      </p>

      {state.error ? (
        <p className="text-sm text-destructive">{state.error}</p>
      ) : null}
      {state.ok ? (
        <p className="text-sm text-success-foreground">Salvo.</p>
      ) : null}

      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando…" : supplier ? "Salvar" : "Criar fornecedor"}
        </Button>
      </div>
    </ActionForm>
  );
}
