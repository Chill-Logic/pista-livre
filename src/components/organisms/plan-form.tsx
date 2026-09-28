"use client";

import { useActionState } from "react";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import { Checkbox } from "@/components/atoms/checkbox";
import { Textarea } from "@/components/atoms/textarea";
import { FormField } from "@/components/molecules/form-field";
import { InputField } from "@/components/molecules/input-field";
import { SelectField } from "@/components/molecules/select-field";
import { MoneyField } from "@/components/molecules/money-field";
import { RATE_PERIODS } from "@/core/vehicles/vehicle.entity";
import {
  SUGGESTED_PLAN_HIGHLIGHTS,
  type Plan,
} from "@/core/plans/plan.entity";
import { ratePeriodLabel } from "@/lib/labels";
import type { ActionState } from "@/lib/action-result";

type Action = (state: ActionState, fd: FormData) => Promise<ActionState>;

export function PlanForm({ action, plan }: { action: Action; plan?: Plan }) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    action,
    {},
  );

  const highlights = (
    plan?.highlights.length ? plan.highlights : [...SUGGESTED_PLAN_HIGHLIGHTS]
  ).join("\n");

  return (
    <ActionForm action={formAction} className="space-y-4">
      {plan ? <input type="hidden" name="planId" value={plan.id} /> : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <InputField
          label="Nome do plano"
          name="name"
          required
          defaultValue={plan?.name}
          placeholder="Ex.: Plano flexível"
        />
        <InputField
          label="Chamada (opcional)"
          name="description"
          defaultValue={plan?.description ?? ""}
          placeholder="Ex.: sem fidelidade, encerra quando quiser"
        />
        <MoneyField
          label="Valor (R$)"
          name="rate"
          required
          defaultValue={plan?.rate ?? null}
        />
        <SelectField
          label="Periodicidade do pagamento"
          name="ratePeriod"
          defaultValue={plan?.ratePeriod ?? "MONTHLY"}
          options={RATE_PERIODS.map((p) => ({
            value: p,
            label: ratePeriodLabel(p),
          }))}
        />
        <InputField
          label="Duração (meses)"
          name="durationMonths"
          type="number"
          min={1}
          max={120}
          defaultValue={plan?.durationMonths ?? ""}
          placeholder="Em branco = sem prazo fixo"
        />
        <InputField
          label="Ordem de exibição"
          name="sortOrder"
          type="number"
          min={0}
          defaultValue={plan?.sortOrder ?? 0}
        />
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="flex items-center gap-2 text-sm">
          <Checkbox name="renewable" defaultChecked={plan?.renewable ?? false} />
          Renovável mediante solicitação
        </label>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox
            name="noFidelity"
            defaultChecked={plan?.noFidelity ?? false}
          />
          Sem fidelidade (encerra quando quiser)
        </label>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox
            name="ownershipAtEnd"
            defaultChecked={plan?.ownershipAtEnd ?? false}
          />
          Ao cumprir o contrato, o veículo passa a ser do cliente
        </label>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox name="active" defaultChecked={plan?.active ?? true} />
          Ativo (aparece no questionário)
        </label>
      </div>

      <FormField label="O que está incluso (um item por linha)">
        <Textarea
          name="highlights"
          rows={4}
          defaultValue={highlights}
          placeholder={SUGGESTED_PLAN_HIGHLIGHTS.join("\n")}
        />
      </FormField>

      {state.error ? (
        <p className="text-sm text-destructive">{state.error}</p>
      ) : null}
      {state.ok ? <p className="text-sm text-success-foreground">Salvo.</p> : null}

      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando…" : plan ? "Salvar" : "Criar plano"}
        </Button>
      </div>
    </ActionForm>
  );
}
