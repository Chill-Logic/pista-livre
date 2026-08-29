"use client";

import { useActionState } from "react";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import { InputField } from "@/components/molecules/input-field";
import type { ActionState } from "@/lib/action-result";
import { changeCustomerPasswordAction } from "@/app/area-cliente/actions";

export function CustomerPasswordForm() {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    changeCustomerPasswordAction,
    {},
  );

  return (
    <ActionForm action={formAction} className="space-y-4">
      <InputField
        label="Senha atual"
        name="currentPassword"
        type="password"
        autoComplete="current-password"
        required
      />
      <InputField
        label="Nova senha"
        name="newPassword"
        type="password"
        autoComplete="new-password"
        required
        placeholder="Mínimo 6 caracteres"
      />

      {state.error ? (
        <p className="text-sm text-destructive">{state.error}</p>
      ) : null}
      {state.ok ? (
        <p className="text-sm text-success-foreground">Senha atualizada.</p>
      ) : null}

      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Salvando…" : "Alterar senha"}
      </Button>
    </ActionForm>
  );
}
