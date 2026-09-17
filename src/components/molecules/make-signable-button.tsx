"use client";

import { useActionState } from "react";
import { PenLine } from "lucide-react";
import { Button } from "@/components/atoms/button";
import { ActionForm } from "@/components/molecules/action-form";
import { createSignatureRequestAction } from "@/app/gestao/assinaturas/actions";
import type { ActionState } from "@/lib/action-result";

/**
 * Torna um PDF anexado assinável: cria o pedido em RASCUNHO e leva o operador
 * para a configuração. Nada vai ao provedor aqui — só no "Solicitar
 * assinatura(s)", lá dentro.
 *
 * Só aparece em PDF: é o único formato que emitimos para assinatura.
 */
export function MakeSignableButton({
  documentId,
  contentType,
  filename,
}: {
  documentId: string;
  contentType: string;
  filename: string;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    createSignatureRequestAction,
    {},
  );

  const isPdf =
    contentType === "application/pdf" ||
    filename.toLowerCase().endsWith(".pdf");
  if (!isPdf) return null;

  return (
    <ActionForm action={formAction} className="contents">
      <input type="hidden" name="documentId" value={documentId} />
      <Button
        type="submit"
        variant="ghost"
        size="icon"
        disabled={pending}
        title={state.error ?? "Tornar assinável"}
        aria-label="Tornar assinável"
      >
        <PenLine className="h-4 w-4" />
      </Button>
    </ActionForm>
  );
}
