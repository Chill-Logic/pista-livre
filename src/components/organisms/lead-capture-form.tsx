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

/** A captação devolve o link do questionário para seguir na hora. */
export interface LeadCaptureState extends ActionState {
  questionnaireUrl?: string;
}

type Action = (
  state: LeadCaptureState,
  fd: FormData,
) => Promise<LeadCaptureState>;

/** Public lead form. Captures last-touch from the URL and first-touch from a
 * durable cookie (set on the very first visit). */
export function LeadCaptureForm({
  action,
  models,
}: {
  action: Action;
  models: { id: string; label: string }[];
}) {
  const [state, dispatch, pending] = useActionState<LeadCaptureState, FormData>(
    action,
    {},
  );
  const { first, last, ref } = useAttribution();
  const [phone, setPhone] = useState("");
  const [vehicle, setVehicle] = useState("");

  if (state.ok) {
    return (
      <div className="rounded-lg border bg-success/10 p-6 text-center">
        <p className="text-lg font-semibold">Recebemos seu interesse! 🏍️</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Em breve nossa equipe entra em contato com você.
        </p>
        {state.questionnaireUrl ? (
          <div className="mt-4 space-y-2">
            <p className="text-sm">
              Quer adiantar? Responda algumas perguntas rápidas e já veja os
              planos que fazem sentido pra você.
            </p>
            <Button asChild className="w-full">
              <a href={state.questionnaireUrl}>Responder agora (2 min)</a>
            </Button>
          </div>
        ) : null}
      </div>
    );
  }

  // Se o veículo escolhido bate com um do estoque → manda o id; senão é sugestão.
  const matched = models.find((m) => m.label === vehicle);

  return (
    <ActionForm action={dispatch} className="space-y-4">
      <HoneypotField />
      <AttributionFields first={first} last={last} refCode={ref} />
      <input type="hidden" name="desiredModelId" value={matched?.id ?? ""} />
      <input
        type="hidden"
        name="desiredVehicle"
        value={matched ? "" : vehicle}
      />

      <InputField label="Seu nome" name="name" required placeholder="Nome completo" />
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

      {state.error ? (
        <p className="text-sm text-destructive">{state.error}</p>
      ) : null}

      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Enviando…" : "Quero alugar"}
      </Button>
    </ActionForm>
  );
}
