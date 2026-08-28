"use client";

import { useActionState } from "react";
import { Button } from "@/components/atoms/button";
import { InputField } from "@/components/molecules/input-field";
import { SelectField } from "@/components/molecules/select-field";
import { USER_ROLES, type User } from "@/core/users/user.entity";
import { userRoleLabel } from "@/lib/labels";
import type { ActionState } from "@/lib/action-result";
import { updateUserAction } from "@/app/gestao/usuarios/actions";

export function UserEditForm({
  user,
  canEditRole = true,
}: {
  user: User;
  canEditRole?: boolean;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    updateUserAction,
    {},
  );

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="userId" value={user.id} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <InputField label="Nome" name="name" required defaultValue={user.name} />
        <InputField
          label="E-mail"
          name="email"
          type="email"
          required
          defaultValue={user.email}
        />
        <SelectField
          label="Perfil"
          name="role"
          defaultValue={user.role}
          disabled={!canEditRole}
          options={USER_ROLES.map((r) => ({
            value: r,
            label: userRoleLabel(r),
          }))}
        />
      </div>

      {state.error ? (
        <p className="text-sm text-destructive">{state.error}</p>
      ) : null}
      {state.ok ? (
        <p className="text-sm text-success-foreground">Dados atualizados.</p>
      ) : null}

      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando…" : "Salvar dados"}
        </Button>
      </div>
    </form>
  );
}
