"use client";

import { useActionState } from "react";
import { Button } from "@/components/atoms/button";
import { Card } from "@/components/atoms/card";
import { Input } from "@/components/atoms/input";
import { Label } from "@/components/atoms/label";
import { Textarea } from "@/components/atoms/textarea";
import { ActionForm } from "@/components/molecules/action-form";
import { SelectField } from "@/components/molecules/select-field";
import { updateSignatureRequestAction } from "@/app/gestao/assinaturas/actions";
import type { ActionState } from "@/lib/action-result";
import {
  MAX_DEADLINE_DAYS,
  REMIND_INTERVALS,
  type SignatureRequest,
} from "@/core/signatures/signature-request.entity";

/** Data de calendário em UTC — combina com o que o servidor grava (fim do dia). */
function toDateInput(date: Date | null): string {
  return date ? date.toISOString().slice(0, 10) : "";
}

/**
 * Configuração do pedido. Tudo aqui é local e reversível enquanto é rascunho —
 * só vai ao provedor no "Solicitar assinatura(s)".
 */
export function SignatureSettingsForm({
  request,
  readOnly,
}: {
  request: SignatureRequest;
  readOnly: boolean;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    updateSignatureRequestAction,
    {},
  );

  if (readOnly) {
    return (
      <Card className="grid gap-3 p-4 text-sm sm:grid-cols-2">
        <div>
          <p className="text-xs font-medium text-muted-foreground">Nome</p>
          <p>{request.name}</p>
        </div>
        <div>
          <p className="text-xs font-medium text-muted-foreground">Lembrete</p>
          <p>a cada {request.remindInterval} dia(s)</p>
        </div>
        {request.message ? (
          <div className="sm:col-span-2">
            <p className="text-xs font-medium text-muted-foreground">
              Mensagem no convite
            </p>
            <p className="whitespace-pre-wrap">{request.message}</p>
          </div>
        ) : null}
      </Card>
    );
  }

  return (
    <ActionForm action={formAction}>
      <Card className="space-y-4 p-4">
        <input type="hidden" name="id" value={request.id} />

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="sig-name">Nome do documento</Label>
            <Input
              id="sig-name"
              name="name"
              defaultValue={request.name}
              placeholder="Como o signatário verá o documento"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="sig-deadline">
              Prazo para assinar (até {MAX_DEADLINE_DAYS} dias)
            </Label>
            <Input
              id="sig-deadline"
              name="deadlineAt"
              type="date"
              defaultValue={toDateInput(request.deadlineAt)}
            />
          </div>
          <div className="space-y-1">
            <SelectField
              label="Reenviar lembrete"
              name="remindInterval"
              defaultValue={String(request.remindInterval)}
              options={REMIND_INTERVALS.filter((d) => d <= 7).map((days) => ({
                value: String(days),
                label:
                  days === 1 ? "A cada 1 dia" : `A cada ${days} dias`,
              }))}
            />
            <p className="text-[11px] text-muted-foreground">
              Frequência com que o provedor cobra quem ainda não assinou — não é
              a duração do prazo.
            </p>
          </div>
          <label className="flex items-center gap-2 self-end text-sm">
            <input
              type="checkbox"
              name="autoClose"
              defaultChecked={request.autoClose}
              className="h-4 w-4 rounded border-input"
            />
            Finalizar sozinho após a última assinatura
          </label>
        </div>

        <div className="space-y-1">
          <Label htmlFor="sig-message">Mensagem no convite (opcional)</Label>
          <Textarea
            id="sig-message"
            name="message"
            rows={3}
            defaultValue={request.message ?? ""}
            placeholder="Texto que o signatário lê junto do convite"
          />
        </div>

        {state.error ? (
          <p className="text-sm text-destructive">{state.error}</p>
        ) : null}

        <div className="flex justify-end">
          <Button type="submit" disabled={pending}>
            {pending ? "Salvando…" : "Salvar configuração"}
          </Button>
        </div>
      </Card>
    </ActionForm>
  );
}
