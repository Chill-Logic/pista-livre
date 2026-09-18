"use client";

import { useActionState } from "react";
import { Send } from "lucide-react";
import { Button } from "@/components/atoms/button";
import { ActionForm } from "@/components/molecules/action-form";
import { notifySignerAction } from "@/app/gestao/assinaturas/actions";
import type { ActionState } from "@/lib/action-result";

/**
 * Reenvia o convite de assinatura a um signatário. Gratuito no provedor e só
 * por e-mail — é o que resta quando o convite cai em spam, já que a v3 não
 * expõe um link de assinatura que a gente pudesse repassar.
 */
export function ResendInviteButton({
  requestId,
  signerId,
}: {
  requestId: string;
  signerId: string;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    notifySignerAction,
    {},
  );

  return (
    <ActionForm action={formAction} className="contents">
      <input type="hidden" name="id" value={requestId} />
      <input type="hidden" name="signerId" value={signerId} />
      <Button
        type="submit"
        variant="ghost"
        size="sm"
        disabled={pending}
        title={state.error ?? "Reenviar o convite por e-mail"}
      >
        <Send className="mr-1 h-3.5 w-3.5" />
        {pending ? "Enviando…" : state.ok ? "Reenviado" : "Reenviar"}
      </Button>
    </ActionForm>
  );
}
