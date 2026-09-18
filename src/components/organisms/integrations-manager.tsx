"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Circle, Plug } from "lucide-react";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import { Badge } from "@/components/atoms/badge";
import { Checkbox } from "@/components/atoms/checkbox";
import { InputField } from "@/components/molecules/input-field";
import { FormField } from "@/components/molecules/form-field";
import { Textarea } from "@/components/atoms/textarea";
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
type TestState = ActionState & { message?: string };
type TestAction = (state: TestState, fd: FormData) => Promise<TestState>;

/** Providers that expose a live "test connection" round-trip. */
const TESTABLE = new Set(["inter", "clicksign"]);

/** O que o "Testar conexão" exercita em cada provedor. */
const TEST_HINT: Record<string, string> = {
  inter: "Testa credenciais + mTLS ao vivo (usa a config salva no banco).",
  clicksign:
    "Faz uma leitura na API (usa a config salva no banco). Separa token de ambiente errado de e-mail do usuário de API não configurado no painel.",
};

/**
 * Per-provider integration config. The form is built dynamically from each
 * provider's field catalog. Secrets are never prefilled — blank means "keep the
 * stored value"; a placeholder marks the ones already configured. Multi-line
 * fields (PEM cert/key) render as a textarea.
 */
export function IntegrationsManager({
  integrations,
  saveAction,
  testAction,
  registerWebhookAction,
  checkWebhookAction,
  webhookUrl,
}: {
  integrations: IntegrationView[];
  saveAction: Action;
  testAction: TestAction;
  registerWebhookAction: TestAction;
  checkWebhookAction: TestAction;
  webhookUrl: string;
}) {
  return (
    <ul className="divide-y divide-border rounded-lg border">
      {integrations.map((it) => (
        <IntegrationRow
          key={it.provider}
          it={it}
          saveAction={saveAction}
          testAction={testAction}
          registerWebhookAction={registerWebhookAction}
          checkWebhookAction={checkWebhookAction}
          webhookUrl={webhookUrl}
        />
      ))}
    </ul>
  );
}

function IntegrationRow({
  it,
  saveAction,
  testAction,
  registerWebhookAction,
  checkWebhookAction,
  webhookUrl,
}: {
  it: IntegrationView;
  saveAction: Action;
  testAction: TestAction;
  registerWebhookAction: TestAction;
  checkWebhookAction: TestAction;
  webhookUrl: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, dispatch, pending] = useActionState<ActionState, FormData>(
    saveAction,
    {},
  );
  const [testState, runTest, testing] = useActionState<TestState, FormData>(
    testAction,
    {},
  );
  const [hookState, runHook, hooking] = useActionState<TestState, FormData>(
    registerWebhookAction,
    {},
  );
  const [checkState, runCheck, checking] = useActionState<TestState, FormData>(
    checkWebhookAction,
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
        <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{it.label}</DialogTitle>
          </DialogHeader>
          <ActionForm action={dispatch} className="space-y-3">
            <input type="hidden" name="provider" value={it.provider} />
            {it.fields.map((f) => {
              const label = f.label + (f.required ? " *" : "");
              const help = f.help ? (
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {f.help}
                </p>
              ) : null;
              const fieldId = `field_${f.key}`;

              // Checkbox group (e.g. Inter scopes) — stored space-joined.
              if (f.options) {
                const checked = new Set(f.value.split(/\s+/).filter(Boolean));
                return (
                  <FormField key={f.key} label={label}>
                    <div className="grid gap-1.5">
                      {f.options.map((opt) => (
                        <label
                          key={opt.value}
                          className="flex items-center gap-2 text-xs"
                        >
                          <Checkbox
                            name={fieldId}
                            value={opt.value}
                            defaultChecked={checked.has(opt.value)}
                          />
                          {opt.label}
                        </label>
                      ))}
                    </div>
                    {help}
                  </FormField>
                );
              }

              // File upload (e.g. Inter PEM cert/key) — empty = keep stored.
              if (f.file) {
                return (
                  <FormField key={f.key} label={label} htmlFor={fieldId}>
                    <input
                      id={fieldId}
                      name={fieldId}
                      type="file"
                      accept={f.accept}
                      className="block w-full text-xs text-muted-foreground file:mr-3 file:rounded-md file:border-0 file:bg-secondary file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-secondary-foreground hover:file:bg-secondary/80"
                    />
                    {f.isSet ? (
                      <p className="text-[11px] text-success-foreground">
                        ✓ Arquivo configurado — envie um novo só para substituir.
                      </p>
                    ) : null}
                    {help}
                  </FormField>
                );
              }

              const placeholder =
                f.secret && f.isSet
                  ? "•••• configurado (deixe em branco p/ manter)"
                  : f.placeholder;
              return f.multiline ? (
                <FormField key={f.key} label={label} htmlFor={fieldId}>
                  <Textarea
                    id={fieldId}
                    name={fieldId}
                    autoComplete="off"
                    rows={5}
                    className="font-mono text-xs"
                    defaultValue={f.secret ? "" : f.value}
                    placeholder={placeholder}
                  />
                  {help}
                </FormField>
              ) : (
                <div key={f.key}>
                  <InputField
                    label={label}
                    name={fieldId}
                    type={f.secret ? "password" : "text"}
                    autoComplete="off"
                    defaultValue={f.secret ? "" : f.value}
                    placeholder={placeholder}
                  />
                  {help}
                </div>
              );
            })}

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

          {TESTABLE.has(it.provider) ? (
            <div className="mt-4 space-y-2 border-t pt-3">
              <p className="text-xs text-muted-foreground">
                {TEST_HINT[it.provider] ??
                  "Testa as credenciais salvas no banco."}
              </p>
              {testState.ok && testState.message ? (
                <p className="rounded-md bg-success/10 p-2 text-xs text-success-foreground">
                  {testState.message}
                </p>
              ) : null}
              {testState.error ? (
                <p className="rounded-md bg-destructive/10 p-2 text-xs text-destructive">
                  {testState.error}
                </p>
              ) : null}
              <ActionForm action={runTest}>
                <input type="hidden" name="provider" value={it.provider} />
                <Button
                  type="submit"
                  variant="outline"
                  size="sm"
                  disabled={testing}
                >
                  <Plug className="mr-1.5 h-3.5 w-3.5" />
                  {testing ? "Testando…" : "Testar conexão"}
                </Button>
              </ActionForm>

              {it.provider === "inter" ? (
              <div className="space-y-2 border-t pt-3">
                <p className="text-xs text-muted-foreground">
                  URL do webhook (o Inter vai chamar aqui). Precisa ser pública
                  (produção); em localhost use o botão “Sincronizar status” no
                  reembolso.
                </p>
                <ActionForm action={runHook} className="space-y-2">
                  <InputField
                    label="URL do webhook"
                    name="url"
                    defaultValue={webhookUrl}
                    className="font-mono text-xs"
                  />
                  {hookState.ok && hookState.message ? (
                    <p className="rounded-md bg-success/10 p-2 text-xs text-success-foreground">
                      {hookState.message}
                    </p>
                  ) : null}
                  {hookState.error ? (
                    <p className="rounded-md bg-destructive/10 p-2 text-xs text-destructive">
                      {hookState.error}
                    </p>
                  ) : null}
                  <Button
                    type="submit"
                    variant="outline"
                    size="sm"
                    disabled={hooking}
                  >
                    {hooking ? "Registrando…" : "Registrar webhook no Inter"}
                  </Button>
                </ActionForm>

                {checkState.ok && checkState.message ? (
                  <p className="rounded-md bg-secondary p-2 text-xs text-muted-foreground">
                    {checkState.message}
                  </p>
                ) : null}
                {checkState.error ? (
                  <p className="rounded-md bg-destructive/10 p-2 text-xs text-destructive">
                    {checkState.error}
                  </p>
                ) : null}
                <ActionForm action={runCheck}>
                  <Button
                    type="submit"
                    variant="ghost"
                    size="sm"
                    disabled={checking}
                  >
                    {checking ? "Consultando…" : "Ver webhook registrado"}
                  </Button>
                </ActionForm>
              </div>
              ) : null}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </li>
  );
}
