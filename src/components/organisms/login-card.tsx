"use client";

import { useActionState } from "react";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { InputField } from "@/components/molecules/input-field";
import { login, type LoginState } from "@/app/gestao/entrar/actions";

export function LoginCard({ callbackUrl }: { callbackUrl?: string }) {
  const [state, formAction, pending] = useActionState<LoginState, FormData>(
    login,
    {},
  );

  return (
    <Card className="w-full max-w-sm">
      <CardHeader className="items-center text-center">
        <CardTitle className="text-2xl text-primary">Pista Livre</CardTitle>
        <p className="text-sm text-muted-foreground">Acesse sua conta</p>
      </CardHeader>
      <CardContent>
        <ActionForm action={formAction} className="space-y-4">
          {callbackUrl ? (
            <input type="hidden" name="callbackUrl" value={callbackUrl} />
          ) : null}
          <InputField
            label="E-mail"
            name="email"
            type="email"
            autoComplete="email"
            required
          />
          <InputField
            label="Senha"
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />

          {state.error ? (
            <p className="text-sm text-destructive">{state.error}</p>
          ) : null}

          <Button type="submit" className="w-full" disabled={pending}>
            {pending ? "Entrando…" : "Entrar"}
          </Button>
        </ActionForm>
      </CardContent>
    </Card>
  );
}
