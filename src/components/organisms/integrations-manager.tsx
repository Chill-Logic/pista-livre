"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Circle } from "lucide-react";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import { Badge } from "@/components/atoms/badge";
import { Checkbox } from "@/components/atoms/checkbox";
import { InputField } from "@/components/molecules/input-field";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/atoms/dialog";
import type { IntegrationView } from "@/core/integrations/integration.entity";
import type { ActionState } from "@/lib/action-result";

type Action = (state: ActionState, fd: FormData) => Promise<ActionState>;

/**
 * Per-provider integration config. The form is built dynamically from each
 * provider's field catalog. Secrets are never prefilled — blank means "keep the
 * stored value"; a placeholder marks the ones already configured.
 */
export function IntegrationsManager({
  integrations,
  saveAction,
}: {
  integrations: IntegrationView[];
  saveAction: Action;
}) {
  return (
    <ul className="divide-y divide-border rounded-lg border">
      {integrations.map((it) => (
        <IntegrationRow key={it.provider} it={it} saveAction={saveAction} />
      ))}
    </ul>
  );
}

function IntegrationRow({
  it,
  saveAction,
}: {
  it: IntegrationView;
  saveAction: Action;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, dispatch, pending] = useActionState<ActionState, FormData>(
    saveAction,
    {},
  );

  useEffect(() => {
    if (state.ok) {
      setOpen(false);
      router.refresh();
    }
  }, [state.ok, router]);

  return (
    <li className="flex flex-wrap items-center gap-3 p-3">
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-sm font-medium">
          {it.label}
          {it.configured ? (
            <Badge variant={it.active ? "success" : "neutral"}>
              {it.active ? "Configurada" : "Inativa"}
            </Badge>
          ) : (
            <Badge variant="neutral">Não configurada</Badge>
          )}
        </p>
        {it.hint ? (
          <p className="mt-0.5 text-xs text-muted-foreground">{it.hint}</p>
        ) : null}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button variant="outline" size="sm">
            {it.configured ? "Editar" : "Configurar"}
          </Button>
        </DialogTrigger>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{it.label}</DialogTitle>
          </DialogHeader>
          <ActionForm action={dispatch} className="space-y-3">
            <input type="hidden" name="provider" value={it.provider} />
            {it.fields.map((f) => (
              <InputField
                key={f.key}
                label={f.label + (f.required ? " *" : "")}
                name={`field_${f.key}`}
                type={f.secret ? "password" : "text"}
                autoComplete="off"
                defaultValue={f.secret ? "" : f.value}
                placeholder={
                  f.secret && f.isSet
                    ? "•••• configurado (deixe em branco p/ manter)"
                    : f.placeholder
                }
              />
            ))}

            <label className="flex items-center gap-2 text-sm">
              <Checkbox name="active" defaultChecked={it.active} />
              Integração ativa (quando inativa, usa o fallback do ambiente)
            </label>

            {state.error ? (
              <p className="text-sm text-destructive">{state.error}</p>
            ) : null}

            <div className="flex items-center justify-between pt-1">
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                {it.configured ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5 text-success-foreground" />
                    Salvo no banco (cifrado)
                  </>
                ) : (
                  <>
                    <Circle className="h-3.5 w-3.5" />
                    Ainda não salvo
                  </>
                )}
              </span>
              <Button type="submit" disabled={pending}>
                {pending ? "Salvando…" : "Salvar"}
              </Button>
            </div>
          </ActionForm>
        </DialogContent>
      </Dialog>
    </li>
  );
}
