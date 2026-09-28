"use client";

import { useActionState, useState } from "react";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import { InputField } from "@/components/molecules/input-field";
import { CreatableCombobox } from "@/components/molecules/creatable-combobox";
import {
  AttributionFields,
  HoneypotField,
  useAttribution,
} from "@/components/molecules/attribution-fields";
import { maskPhone } from "@/lib/masks";
import type { ActionState } from "@/lib/action-result";

type Action = (state: ActionState, fd: FormData) => Promise<ActionState>;

/** Identificação de quem chegou pelo link — abre a sessão do questionário. */
export function QuestionnaireStartForm({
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
  const { first, last, ref } = useAttribution();
  const [phone, setPhone] = useState("");
  const [vehicle, setVehicle] = useState("");

  const matched = models.find((m) => m.label === vehicle);

  return (
    <ActionForm action={dispatch} className="space-y-4">
      <HoneypotField />
      <AttributionFields first={first} last={last} refCode={ref} />
      <input type="hidden" name="desiredModelId" value={matched?.id ?? ""} />
      <input type="hidden" name="desiredVehicle" value={matched ? "" : vehicle} />

      <InputField
        label="Seu nome"
        name="name"
        required
        placeholder="Nome completo"
      />
      <InputField
        label="WhatsApp"
        name="phone"
        required
        inputMode="tel"
        value={phone}
        onChange={(e) => setPhone(maskPhone(e.target.value))}
        placeholder="(21) 99999-9999"
      />
      <InputField label="E-mail (opcional)" name="email" type="email" />

      {models.length > 0 ? (
        <CreatableCombobox
          label="Qual veículo você quer alugar?"
          name="vehicleChoice"
          options={models.map((m) => m.label)}
          value={vehicle}
          onChange={setVehicle}
          placeholder="Escolha ou sugira um veículo"
          searchPlaceholder="Buscar ou sugerir…"
          createLabel="Sugerir"
        />
      ) : null}

      {state.error ? (
        <p className="text-sm text-destructive">{state.error}</p>
      ) : null}

      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Começando…" : "Começar"}
      </Button>
    </ActionForm>
  );
}
