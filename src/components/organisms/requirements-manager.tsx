"use client";

import { useActionState } from "react";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import { Checkbox } from "@/components/atoms/checkbox";
import { InputField } from "@/components/molecules/input-field";
import { SelectField } from "@/components/molecules/select-field";
import { DeleteRequirementButton } from "@/components/molecules/delete-requirement-button";
import { createRequirementAction } from "@/app/gestao/modelos-vistoria/actions";
import { INSPECTION_ITEM_KINDS } from "@/core/inspections/inspection.entity";
import type { InspectionRequirement } from "@/core/inspections/inspection.entity";
import type { ActionState } from "@/lib/action-result";

const KIND_LABEL: Record<string, string> = {
  PHOTO: "Foto",
  READING: "Leitura",
  CHECK: "Verificação",
};

export function RequirementsManager({
  vehicleTypeId,
  requirements,
}: {
  vehicleTypeId: string;
  requirements: InspectionRequirement[];
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    createRequirementAction,
    {},
  );

  return (
    <div className="space-y-6">
      {requirements.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nenhum item configurado para este tipo.
        </p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border">
          {requirements.map((req) => (
            <li key={req.id} className="flex items-center gap-3 p-3">
              <span className="w-24 shrink-0 text-xs text-muted-foreground">
                {KIND_LABEL[req.kind] ?? req.kind}
              </span>
              <span className="flex-1 text-sm font-medium">
                {req.label}
                {req.required ? (
                  <span className="text-destructive"> *</span>
                ) : null}
              </span>
              <DeleteRequirementButton
                requirementId={req.id}
                vehicleTypeId={vehicleTypeId}
              />
            </li>
          ))}
        </ul>
      )}

      <ActionForm
        action={formAction}
        className="flex flex-wrap items-end gap-3 rounded-lg border border-dashed p-4"
      >
        <input type="hidden" name="vehicleTypeId" value={vehicleTypeId} />
        <div className="min-w-48 flex-1">
          <InputField
            label="Novo item"
            name="label"
            required
            placeholder="Ex.: Painel / hodômetro"
          />
        </div>
        <div className="w-40">
          <SelectField
            label="Tipo"
            name="kind"
            defaultValue="PHOTO"
            options={INSPECTION_ITEM_KINDS.map((k) => ({
              value: k,
              label: KIND_LABEL[k] ?? k,
            }))}
          />
        </div>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <Checkbox name="required" defaultChecked />
          Obrigatório
        </label>
        <Button type="submit" disabled={pending}>
          {pending ? "Adicionando…" : "Adicionar"}
        </Button>
        {state.error ? (
          <p className="w-full text-sm text-destructive">{state.error}</p>
        ) : null}
      </ActionForm>
    </div>
  );
}
