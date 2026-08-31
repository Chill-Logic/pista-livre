"use client";

import { useActionState, useState } from "react";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import { InputField } from "@/components/molecules/input-field";
import { SelectField } from "@/components/molecules/select-field";
import { CreatableCombobox } from "@/components/molecules/creatable-combobox";
import { Textarea } from "@/components/atoms/textarea";
import { STAFF_LEAD_ORIGINS } from "@/core/crm/channel-presets";
import { maskPhone } from "@/lib/masks";
import type { ActionState } from "@/lib/action-result";

type Action = (state: ActionState, fd: FormData) => Promise<ActionState>;

/** Criação manual de lead pelo staff (outbound). Redireciona pro lead ao criar. */
export function StaffLeadForm({
  action,
  models,
}: {
  action: Action;
  models: { id: string; label: string }[];
}) {
  const [state, dispatch, pending] = useActionState<ActionState, FormData>(
    action,
    {},
  );
  const [phone, setPhone] = useState("");
  const [vehicle, setVehicle] = useState("");
  const matched = models.find((m) => m.label === vehicle);

  return (
    <ActionForm action={dispatch} className="space-y-4">
      <input type="hidden" name="desiredModelId" value={matched?.id ?? ""} />
      <input
        type="hidden"
        name="desiredVehicle"
        value={matched ? "" : vehicle}
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <InputField label="Nome" name="name" required placeholder="Nome do lead" />
        <InputField
          label="WhatsApp / telefone"
          name="phone"
          required
          inputMode="tel"
          value={phone}
          onChange={(e) => setPhone(maskPhone(e.target.value))}
          placeholder="(21) 99999-9999"
        />
        <InputField label="E-mail (opcional)" name="email" type="email" />
        <SelectField
          label="Origem"
          name="origin"
          defaultValue="prospeccao"
          options={STAFF_LEAD_ORIGINS.map((o) => ({
            value: o.key,
            label: o.label,
          }))}
        />
      </div>

      <CreatableCombobox
        label="Veículo de interesse"
        name="vehicleChoice"
        options={models.map((m) => m.label)}
        value={vehicle}
        onChange={setVehicle}
        placeholder="Escolha ou sugira um veículo"
        searchPlaceholder="Buscar ou sugerir…"
        createLabel="Sugerir"
      />

      <div>
        <label className="mb-1 block text-sm font-medium">
          Observação (opcional)
        </label>
        <Textarea name="note" rows={2} placeholder="Como chegou, contexto…" />
      </div>

      {state.error ? (
        <p className="text-sm text-destructive">{state.error}</p>
      ) : null}

      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? "Criando…" : "Criar lead"}
        </Button>
      </div>
    </ActionForm>
  );
}
