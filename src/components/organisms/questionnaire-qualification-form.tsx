"use client";

import { useActionState, useState } from "react";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import { Checkbox } from "@/components/atoms/checkbox";
import { Input } from "@/components/atoms/input";
import { FormField } from "@/components/molecules/form-field";
import { SelectField } from "@/components/molecules/select-field";
import {
  APPS_EXPERIENCE_OPTIONS,
  INCOME_TYPE_OPTIONS,
  WORK_APP_OPTIONS,
} from "@/core/crm/lead.entity";
import type { ActionState } from "@/lib/action-result";

type Action = (state: ActionState, fd: FormData) => Promise<ActionState>;

/**
 * Etapa 1 — as perguntas que o SDR faz antes de apresentar os planos. As
 * respostas ficam no lead, então quem atender depois já sabe o perfil.
 */
export function QuestionnaireQualificationForm({
  action,
  token,
}: {
  action: Action;
  token: string;
}) {
  const [state, dispatch, pending] = useActionState<ActionState, FormData>(
    action,
    {},
  );
  const [otherApp, setOtherApp] = useState("");

  return (
    <ActionForm action={dispatch} className="space-y-6">
      <input type="hidden" name="token" value={token} />

      <FormField label="1. Em quais aplicativos você trabalha hoje?">
        <div className="grid grid-cols-2 gap-2">
          {WORK_APP_OPTIONS.map((app) => (
            <label key={app} className="flex items-center gap-2 text-sm">
              <Checkbox name="workApps" value={app} />
              {app}
            </label>
          ))}
        </div>
        <Input
          className="mt-2"
          placeholder="Outro aplicativo (opcional)"
          value={otherApp}
          onChange={(e) => setOtherApp(e.target.value)}
        />
        {otherApp.trim() ? (
          <input type="hidden" name="workApps" value={otherApp.trim()} />
        ) : null}
      </FormField>

      <SelectField
        label="2. Há quanto tempo você trabalha com esses aplicativos?"
        name="appsExperience"
        placeholder="Selecione"
        options={APPS_EXPERIENCE_OPTIONS.map((o) => ({
          value: o.code,
          label: o.label,
        }))}
      />

      <SelectField
        label="3. Essa é sua única fonte de renda ou é complementar?"
        name="incomeType"
        placeholder="Selecione"
        options={INCOME_TYPE_OPTIONS.map((o) => ({
          value: o.code,
          label: o.label,
        }))}
      />

      <FormField label="4. Seu objetivo final é ter um veículo próprio?">
        <div className="flex gap-4">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="wantsOwnVehicle"
              value="yes"
              defaultChecked
              className="accent-primary"
            />
            Sim, quero conquistar a minha
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="wantsOwnVehicle"
              value="no"
              className="accent-primary"
            />
            Não, prefiro alugar
          </label>
        </div>
      </FormField>

      {state.error ? (
        <p className="text-sm text-destructive">{state.error}</p>
      ) : null}

      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Enviando…" : "Ver os planos"}
      </Button>
    </ActionForm>
  );
}
