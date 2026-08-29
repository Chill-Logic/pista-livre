"use client";

import { useActionState, useState } from "react";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import { Checkbox } from "@/components/atoms/checkbox";
import { Textarea } from "@/components/atoms/textarea";
import { Input } from "@/components/atoms/input";
import { InputField } from "@/components/molecules/input-field";
import { MoneyField } from "@/components/molecules/money-field";
import { SelectField } from "@/components/molecules/select-field";
import { CreatableCombobox } from "@/components/molecules/creatable-combobox";
import { FormField } from "@/components/molecules/form-field";
import {
  MAINTENANCE_SERVICES,
  MAINTENANCE_TYPES,
  type Maintenance,
} from "@/core/maintenances/maintenance.entity";
import { maintenanceServiceLabel, maintenanceTypeLabel } from "@/lib/labels";
import type { ActionState } from "@/lib/action-result";
import { createMaintenanceAction } from "@/app/gestao/manutencoes/actions";

type MaintenanceFormAction = (
  state: ActionState,
  formData: FormData,
) => Promise<ActionState>;

export function MaintenanceForm({
  vehicleId,
  rentalId,
  defaultDate,
  providers,
  action = createMaintenanceAction,
  maintenance,
}: {
  vehicleId: string;
  rentalId?: string;
  /** Prefills the date field (YYYY-MM-DD); still editable for retroactive. */
  defaultDate: string;
  /** Previously used providers (creatable combobox suggestions). */
  providers: string[];
  action?: MaintenanceFormAction;
  /** When set, the form edits this maintenance instead of creating one. */
  maintenance?: Maintenance;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    action,
    {},
  );
  const [provider, setProvider] = useState(maintenance?.provider ?? "");
  const isEdit = Boolean(maintenance);

  return (
    <ActionForm action={formAction} className="space-y-6">
      <input type="hidden" name="vehicleId" value={vehicleId} />
      {rentalId ? (
        <input type="hidden" name="rentalId" value={rentalId} />
      ) : null}
      {maintenance ? (
        <input type="hidden" name="maintenanceId" value={maintenance.id} />
      ) : null}

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <SelectField
          label="Tipo"
          name="type"
          defaultValue={maintenance?.type ?? "CORRECTIVE"}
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
          defaultValue={maintenance?.mileage ?? ""}
        />
        <MoneyField
          label="Valor (R$)"
          name="cost"
          defaultValue={maintenance?.cost ?? null}
        />
        <CreatableCombobox
          label="Oficina / prestador"
          name="provider"
          value={provider}
          onChange={setProvider}
          options={providers}
          placeholder="Selecione ou digite"
          searchPlaceholder="Buscar ou cadastrar…"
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
                <Checkbox
                  name="services"
                  value={s}
                  defaultChecked={maintenance?.services.includes(s) ?? false}
                />
                {maintenanceServiceLabel(s)}
              </label>
              <Input
                name={`svcDetail_${s}`}
                placeholder="Especifique (opcional)"
                className="h-8 text-sm"
                defaultValue={maintenance?.serviceDetails?.[s] ?? ""}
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
          defaultValue={maintenance?.description ?? ""}
        />
      </FormField>

      {state.error ? (
        <p className="text-sm text-destructive">{state.error}</p>
      ) : null}

      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending
            ? "Salvando…"
            : isEdit
              ? "Salvar manutenção"
              : "Registrar manutenção"}
        </Button>
      </div>
    </ActionForm>
  );
}
