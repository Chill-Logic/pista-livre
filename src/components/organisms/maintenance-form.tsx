"use client";

import { useActionState } from "react";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import { Checkbox } from "@/components/atoms/checkbox";
import { Textarea } from "@/components/atoms/textarea";
import { Input } from "@/components/atoms/input";
import { InputField } from "@/components/molecules/input-field";
import { SelectField } from "@/components/molecules/select-field";
import { FormField } from "@/components/molecules/form-field";
import {
  MAINTENANCE_SERVICES,
  MAINTENANCE_TYPES,
} from "@/core/maintenances/maintenance.entity";
import { maintenanceServiceLabel, maintenanceTypeLabel } from "@/lib/labels";
import type { ActionState } from "@/lib/action-result";
import { createMaintenanceAction } from "@/app/gestao/manutencoes/actions";

export function MaintenanceForm({
  vehicleId,
  rentalId,
  defaultDate,
}: {
  vehicleId: string;
  rentalId?: string;
  /** Prefills the date field (YYYY-MM-DD); still editable for retroactive. */
  defaultDate: string;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    createMaintenanceAction,
    {},
  );

  return (
    <ActionForm action={formAction} className="space-y-6">
      <input type="hidden" name="vehicleId" value={vehicleId} />
      {rentalId ? (
        <input type="hidden" name="rentalId" value={rentalId} />
      ) : null}

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <SelectField
          label="Tipo"
          name="type"
          defaultValue="CORRECTIVE"
          options={MAINTENANCE_TYPES.map((t) => ({
            value: t,
            label: maintenanceTypeLabel(t),
          }))}
        />
        <InputField
          label="Data da manutenção"
          name="performedAt"
          type="date"
          required
          defaultValue={defaultDate}
        />
        <InputField
          label="Quilometragem (km)"
          name="mileage"
          type="number"
          min="0"
          inputMode="numeric"
          placeholder="Opcional"
        />
        <InputField
          label="Valor (R$)"
          name="cost"
          type="number"
          min="0"
          step="0.01"
          inputMode="decimal"
          placeholder="Opcional"
        />
        <InputField
          label="Oficina / prestador"
          name="provider"
          placeholder="Opcional"
        />
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-muted-foreground">
          Serviços realizados
        </h2>
        <p className="text-xs text-muted-foreground">
          Marque o serviço e, se quiser, especifique (ex.: “Óleo do motor
          20w50”).
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {MAINTENANCE_SERVICES.map((s) => (
            <div key={s} className="space-y-2 rounded-md border p-3">
              <label className="flex items-center gap-2 text-sm font-medium">
                <Checkbox name="services" value={s} />
                {maintenanceServiceLabel(s)}
              </label>
              <Input
                name={`svcDetail_${s}`}
                placeholder="Especifique (opcional)"
                className="h-8 text-sm"
              />
            </div>
          ))}
        </div>
      </section>

      <FormField label="Descrição">
        <Textarea
          name="description"
          rows={3}
          placeholder="Detalhes da manutenção (opcional)"
        />
      </FormField>

      {state.error ? (
        <p className="text-sm text-destructive">{state.error}</p>
      ) : null}

      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando…" : "Registrar manutenção"}
        </Button>
      </div>
    </ActionForm>
  );
}
