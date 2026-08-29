"use client";

import { useActionState, useState } from "react";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import { PhotoSlot } from "@/components/molecules/photo-slot";
import { Checkbox } from "@/components/atoms/checkbox";
import { Textarea } from "@/components/atoms/textarea";
import { InputField } from "@/components/molecules/input-field";
import { SelectField } from "@/components/molecules/select-field";
import { FormField } from "@/components/molecules/form-field";
import {
  INSPECTION_ACTORS,
  INSPECTION_TYPES,
  type InspectionActor,
  type InspectionRequirement,
} from "@/core/inspections/inspection.entity";
import { inspectionActorLabel, inspectionTypeLabel } from "@/lib/labels";
import { createInspectionAction } from "@/app/gestao/inspections-actions";
import type { ActionState } from "@/lib/action-result";

type InspectionFormAction = (
  state: ActionState,
  formData: FormData,
) => Promise<ActionState>;

export function InspectionForm({
  vehicleId,
  requirements,
  action = createInspectionAction,
  rentalId,
  lockedActor,
}: {
  vehicleId: string;
  requirements: InspectionRequirement[];
  /** Server action to submit to (defaults to the /gestao one). */
  action?: InspectionFormAction;
  /** Hidden rentalId (customer portal ties inspections to the rental). */
  rentalId?: string;
  /** When set, the actor is fixed (hidden input) — the selector is hidden. */
  lockedActor?: InspectionActor;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    action,
    {},
  );
  const [type, setType] = useState<string>("FULL");

  const photos = requirements.filter((r) => r.kind === "PHOTO");
  const checks = requirements.filter((r) => r.kind === "CHECK");

  return (
    <ActionForm action={formAction} className="space-y-8">
      <input type="hidden" name="vehicleId" value={vehicleId} />
      {rentalId ? (
        <input type="hidden" name="rentalId" value={rentalId} />
      ) : null}
      {lockedActor ? (
        <input type="hidden" name="performedBy" value={lockedActor} />
      ) : null}

      <section
        className={`grid grid-cols-1 gap-4 ${lockedActor ? "sm:grid-cols-2" : "sm:grid-cols-3"}`}
      >
        <SelectField
          label="Tipo de vistoria"
          name="type"
          value={type}
          onValueChange={setType}
          options={INSPECTION_TYPES.map((t) => ({
            value: t,
            label: inspectionTypeLabel(t),
          }))}
        />
        {lockedActor ? null : (
          <SelectField
            label="Realizada por"
            name="performedBy"
            defaultValue="LESSOR"
            options={INSPECTION_ACTORS.map((a) => ({
              value: a,
              label: inspectionActorLabel(a),
            }))}
          />
        )}
        <InputField
          label="Quilometragem (km)"
          name="mileage"
          type="number"
          min="0"
          inputMode="numeric"
          required
          placeholder="Odômetro atual"
        />
      </section>

      {type === "FULL" && photos.length > 0 ? (
        <section className="space-y-4">
          <h2 className="text-sm font-semibold text-muted-foreground">
            Fotos {`(${photos.length})`}
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {photos.map((req) => (
              <PhotoSlot
                key={req.id}
                name={`photo_${req.key}`}
                label={req.label}
                required={req.required}
              />
            ))}
          </div>
        </section>
      ) : null}

      {type === "FULL" && checks.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-muted-foreground">
            Verificações
          </h2>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {checks.map((req) => (
              <label key={req.id} className="flex items-center gap-2 text-sm">
                <Checkbox name={`check_${req.key}`} />
                {req.label}
              </label>
            ))}
          </div>
        </section>
      ) : null}

      <FormField label="Observações">
        <Textarea name="notes" rows={3} placeholder="Notas da vistoria" />
      </FormField>

      {state.error ? (
        <p className="text-sm text-destructive">{state.error}</p>
      ) : null}

      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando…" : "Salvar vistoria"}
        </Button>
      </div>
    </ActionForm>
  );
}
