"use client";

import { useActionState, useEffect, useRef } from "react";
import { Button } from "@/components/atoms/button";
import { InputField } from "@/components/molecules/input-field";
import type { ActionState } from "@/lib/action-result";
import { updatePasswordAction } from "@/app/gestao/usuarios/actions";

export function UserPasswordForm({
  userId,
  isSelf = true,
}: {
  userId: string;
  isSelf?: boolean;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    updatePasswordAction,
    {},
  );
  const formRef = useRef<HTMLFormElement>(null);

  // Clear the fields after a successful change.
  useEffect(() => {
    if (state.ok) formRef.current?.reset();
  }, [state.ok]);

  return (
    <form ref={formRef} action={formAction} className="space-y-4">
      <input type="hidden" name="userId" value={userId} />
      <InputField
        label={isSelf ? "Senha atual" : "Sua senha atual"}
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
        placeholder="Mínimo 8 caracteres"
      />

      {state.error ? (
        <p className="text-sm text-destructive">{state.error}</p>
      ) : null}
      {state.ok ? (
        <p className="text-sm text-success-foreground">Senha atualizada.</p>
      ) : null}

      <div className="flex justify-end">
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? "Atualizando…" : "Alterar senha"}
        </Button>
      </div>
    </form>
  );
}
