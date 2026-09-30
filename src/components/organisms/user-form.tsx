"use client";

import { useActionState, useState } from "react";
import { ActionForm } from "@/components/molecules/action-form";
import Link from "next/link";
import { Button } from "@/components/atoms/button";
import { Card, CardContent } from "@/components/atoms/card";
import { InputField } from "@/components/molecules/input-field";
import { SelectField } from "@/components/molecules/select-field";
import { USER_ROLES } from "@/core/users/user.entity";
import { userRoleLabel } from "@/lib/labels";
import { maskCpf } from "@/lib/masks";
import type { ActionState } from "@/lib/action-result";
import { createUserAction } from "@/app/gestao/usuarios/actions";

export function UserForm() {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    createUserAction,
    {},
  );
  const [cpf, setCpf] = useState("");

  return (
    <Card>
      <CardContent className="pt-6">
        <ActionForm action={formAction} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <InputField
              label="Nome"
              name="name"
              required
              placeholder="João Silva"
            />
            <InputField
              label="E-mail"
              name="email"
              type="email"
              required
              placeholder="joao@empresa.com"
            />
            <InputField
              label="CPF"
              name="cpf"
              required
              inputMode="numeric"
              placeholder="000.000.000-00"
              value={cpf}
              onChange={(e) => setCpf(maskCpf(e.target.value))}
            />
            <InputField
              label="Data de nascimento"
              name="birthDate"
              type="date"
            />
            <InputField
              label="Senha"
              name="password"
              type="password"
              required
              placeholder="Mínimo 8 caracteres"
            />
            <SelectField
              label="Perfil"
              name="role"
              defaultValue="ADMIN"
              options={USER_ROLES.map((r) => ({
                value: r,
                label: userRoleLabel(r),
              }))}
            />
          </div>

          {state.error ? (
            <p className="text-sm text-destructive">{state.error}</p>
          ) : null}

          <div className="flex justify-end gap-2">
            <Button asChild type="button" variant="outline">
              <Link href="/gestao/usuarios">Cancelar</Link>
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Salvando…" : "Criar usuário"}
            </Button>
          </div>
        </ActionForm>
      </CardContent>
    </Card>
  );
}
