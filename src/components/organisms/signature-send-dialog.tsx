"use client";

import { useActionState, useEffect, useState } from "react";
import { Send } from "lucide-react";
import { Button } from "@/components/atoms/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/atoms/dialog";
import { ActionForm } from "@/components/molecules/action-form";
import { sendSignatureRequestAction } from "@/app/gestao/assinaturas/actions";
import type { ActionState } from "@/lib/action-result";
import { formatCalendarDate } from "@/lib/format";
import { signerChannelLabel, signerRoleLabel } from "@/lib/labels";
import type { SignatureRequest } from "@/core/signatures/signature-request.entity";

/**
 * Último passo do fluxo: mostra TUDO o que foi configurado e só então envia.
 *
 * É o ponto sem volta — a partir daqui existe um envelope no provedor e os
 * signatários são notificados. Por isso o resumo repete quem assina, em que
 * ordem e por qual canal, em vez de um "tem certeza?" genérico.
 */
export function SignatureSendDialog({
  request,
  blockers,
}: {
  request: SignatureRequest;
  blockers: string[];
}) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    sendSignatureRequestAction,
    {},
  );

  useEffect(() => {
    if (state.ok) setOpen(false);
  }, [state.ok]);

  const ordered = [...request.signers].sort((a, b) => a.order - b.order);
  const blocked = blockers.length > 0;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button disabled={blocked}>
          <Send className="mr-2 h-4 w-4" />
          Solicitar assinatura(s)
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Solicitar assinatura(s)?</DialogTitle>
          <DialogDescription>
            Confira antes de enviar. Ao confirmar, o documento vai para o
            provedor e os signatários são avisados — depois disso a configuração
            não pode mais ser alterada por aqui.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-sm">
          <div>
            <p className="text-xs font-medium text-muted-foreground">
              Documento
            </p>
            <p className="font-medium">{request.name}</p>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">
              Ordem de assinatura
            </p>
            <ol className="space-y-2">
              {ordered.map((signer, index) => {
                const previous = index > 0 ? ordered[index - 1] : null;
                const parallel = previous?.order === signer.order;
                return (
                  <li
                    key={signer.id}
                    className="rounded-md border border-border px-3 py-2"
                  >
                    <p className="font-medium">
                      {parallel ? "— junto com o anterior" : `${index + 1}º`}{" "}
                      {signer.name}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {signer.email} · {signerRoleLabel(signer.role)}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Convite e validação por{" "}
                      {signerChannelLabel(signer.notify)}
                      {signer.phone ? ` · ${signer.phone}` : ""}
                    </p>
                  </li>
                );
              })}
            </ol>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <p className="font-medium text-muted-foreground">Prazo</p>
              <p>
                {request.deadlineAt
                  ? formatCalendarDate(request.deadlineAt)
                  : "Padrão do provedor (30 dias)"}
              </p>
            </div>
            <div>
              <p className="font-medium text-muted-foreground">Lembrete</p>
              <p>
                a cada {request.remindInterval}{" "}
                {request.remindInterval === 1 ? "dia" : "dias"}, até assinar
              </p>
            </div>
          </div>

          {request.message ? (
            <div>
              <p className="text-xs font-medium text-muted-foreground">
                Mensagem no convite
              </p>
              <p className="whitespace-pre-wrap text-xs">{request.message}</p>
            </div>
          ) : null}

          {ordered.some((s) => s.notify === "WHATSAPP" || s.notify === "SMS") ? (
            <p className="rounded-md bg-secondary p-2 text-xs text-muted-foreground">
              Há convite por WhatsApp/SMS — esses canais costumam ser tarifados
              à parte pelo provedor.
            </p>
          ) : null}
        </div>

        {state.error ? (
          <p className="text-sm text-destructive">{state.error}</p>
        ) : null}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => setOpen(false)}
            disabled={pending}
          >
            Voltar e revisar
          </Button>
          <ActionForm action={formAction}>
            <input type="hidden" name="id" value={request.id} />
            <Button type="submit" disabled={pending}>
              {pending ? "Enviando…" : "Confirmar e enviar"}
            </Button>
          </ActionForm>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
