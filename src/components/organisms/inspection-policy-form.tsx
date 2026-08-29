"use client";

import { useActionState } from "react";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import { Checkbox } from "@/components/atoms/checkbox";
import { InputField } from "@/components/molecules/input-field";
import { updatePolicyAction } from "@/app/gestao/modelos-vistoria/actions";
import type { InspectionPolicy } from "@/core/inspections/inspection.entity";
import type { ActionState } from "@/lib/action-result";

export function InspectionPolicyForm({ policy }: { policy: InspectionPolicy }) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    updatePolicyAction,
    {},
  );

  return (
    <ActionForm action={formAction} className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <InputField
          label="Vistoria completa a cada (dias)"
          name="fullEveryDays"
          type="number"
          min="1"
          defaultValue={String(policy.fullEveryDays)}
        />
        <InputField
          label="Leitura de km a cada (dias)"
          name="kmEveryDays"
          type="number"
          min="1"
          defaultValue={String(policy.kmEveryDays)}
        />
        <InputField
          label="Leitura de km a cada (km)"
          name="kmEveryKm"
          type="number"
          min="1"
          defaultValue={String(policy.kmEveryKm)}
        />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox name="kmOnMaintenance" defaultChecked={policy.kmOnMaintenance} />
        Exigir leitura de km a cada manutenção
      </label>

      {state.error ? (
        <p className="text-sm text-destructive">{state.error}</p>
      ) : null}
      {state.ok ? (
        <p className="text-sm text-success-foreground">Política atualizada.</p>
      ) : null}

      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando…" : "Salvar política"}
        </Button>
      </div>
    </ActionForm>
  );
}
