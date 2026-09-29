"use client";

import { useActionState, useEffect, useState } from "react";
import { Ban, CheckCircle2, Link2Off, Trash2 } from "lucide-react";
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
import {
  cancelSignatureRequestAction,
  confirmSignedSignatureRequestAction,
  deleteSignatureRequestAction,
  unlinkSignatureRequestAction,
} from "@/app/gestao/assinaturas/actions";
import type { ActionState } from "@/lib/action-result";
import type { SignatureRequest } from "@/core/signatures/signature-request.entity";

type Action = (state: ActionState, formData: FormData) => Promise<ActionState>;

/** Um botão + diálogo que explica o efeito REAL no provedor antes de agir. */
function ConfirmAction({
  id,
  action,
  trigger,
  icon,
  title,
  description,
  confirmLabel,
  destructive,
}: {
  id: string;
  action: Action;
  trigger: string;
  icon: React.ReactNode;
  title: string;
  description: React.ReactNode;
  confirmLabel: string;
  destructive?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    action,
    {},
  );

  useEffect(() => {
    if (state.ok) setOpen(false);
  }, [state.ok]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          {icon}
          {trigger}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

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
            Voltar
          </Button>
          <ActionForm action={formAction}>
            <input type="hidden" name="id" value={id} />
            <Button
              type="submit"
              variant={destructive ? "destructive" : "default"}
              disabled={pending}
            >
              {pending ? "Aguarde…" : confirmLabel}
            </Button>
          </ActionForm>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Ações do pedido. O que aparece depende do estado E da origem, porque o efeito
 * no provedor é diferente em cada caso:
 *
 * - rascunho: nada foi criado lá, excluir é local e inofensivo;
 * - enviado: tentamos encerrar o envelope (o provedor recusa se já está em
 *   andamento — aí sobra desvincular);
 * - desvincular: solta o elo e deixa o envelope vivo. É a saída de um vínculo
 *   errado e o ÚNICO jeito de destravar um pedido que o provedor não cancela.
 */
export function SignatureRequestActions({
  request,
}: {
  request: SignatureRequest;
}) {
  const isDraft = request.status === "DRAFT";
  const isSent = request.status === "SENT";
  const imported = request.source === "IMPORTED";

  return (
    <div className="flex flex-wrap items-center gap-2">
      {isDraft || isSent ? (
        <ConfirmAction
          id={request.id}
          action={confirmSignedSignatureRequestAction}
          trigger="Confirmar assinatura"
          icon={<CheckCircle2 className="mr-1.5 h-4 w-4" />}
          title="Confirmar que já foi assinado?"
          description={
            <>
              Registra a assinatura <strong>aqui</strong> — use quando o
              contrato foi assinado fora do sistema (papel, WhatsApp). Nada é
              enviado ao Clicksign. Se for um contrato de locação, a locação vai
              para &ldquo;Assinada&rdquo;, o cadastro vira cliente e o lead é
              fechado como ganho.
            </>
          }
          confirmLabel="Confirmar assinatura"
        />
      ) : null}

      {isDraft ? (
        <ConfirmAction
          id={request.id}
          action={deleteSignatureRequestAction}
          trigger="Excluir rascunho"
          icon={<Trash2 className="mr-1.5 h-4 w-4" />}
          title="Excluir este rascunho?"
          description="Nada foi enviado ao Clicksign ainda, então isto some só com a configuração feita aqui. O PDF continua anexado."
          confirmLabel="Excluir"
          destructive
        />
      ) : null}

      {isSent && !imported ? (
        <ConfirmAction
          id={request.id}
          action={cancelSignatureRequestAction}
          trigger="Cancelar assinatura"
          icon={<Ban className="mr-1.5 h-4 w-4" />}
          title="Cancelar a assinatura?"
          description="Encerra o envelope no Clicksign e marca o pedido como cancelado. Se o envelope já estiver em andamento, o provedor não permite cancelar pela API — nesse caso a mensagem vai explicar o que fazer."
          confirmLabel="Cancelar assinatura"
          destructive
        />
      ) : null}

      {isSent ? (
        <ConfirmAction
          id={request.id}
          action={unlinkSignatureRequestAction}
          trigger="Desvincular"
          icon={<Link2Off className="mr-1.5 h-4 w-4" />}
          title="Desfazer o vínculo?"
          description={
            imported ? (
              <>
                Remove este pedido <strong>daqui</strong>. O envelope segue
                exatamente como está no Clicksign — ninguém é avisado e nenhuma
                assinatura é perdida. Use quando o vínculo foi feito com o PDF
                errado: depois é só vincular de novo.
              </>
            ) : (
              <>
                Remove este pedido <strong>daqui</strong>, mas o envelope
                continua ativo no Clicksign — e este foi criado por nós, então
                ele ficará sem acompanhamento no sistema. Prefira
                &ldquo;Cancelar assinatura&rdquo;; use isto só se o provedor
                recusar o cancelamento.
              </>
            )
          }
          confirmLabel="Desvincular"
          destructive
        />
      ) : null}

      {!isDraft && !isSent ? (
        <ConfirmAction
          id={request.id}
          action={deleteSignatureRequestAction}
          trigger="Excluir"
          icon={<Trash2 className="mr-1.5 h-4 w-4" />}
          title="Excluir este pedido?"
          description="O ciclo já terminou. Isto apaga o histórico de assinatura guardado aqui (quem assinou e quando); o PDF continua anexado e o envelope segue no Clicksign."
          confirmLabel="Excluir"
          destructive
        />
      ) : null}
    </div>
  );
}
