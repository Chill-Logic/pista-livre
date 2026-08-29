"use client";

import { useActionState, useState } from "react";
import { ActionForm } from "@/components/molecules/action-form";
import Link from "next/link";
import { Button } from "@/components/atoms/button";
import { RichTextEditor } from "@/components/molecules/rich-text-editor";
import { finalizeContractAction } from "@/app/gestao/contracts-actions";
import type { ActionState } from "@/lib/action-result";

/**
 * Editable contract preview. Loads the merged draft into a WYSIWYG editor; on
 * save it snapshots the (possibly edited) HTML and generates the PDF.
 */
export function ContractEditor({
  rentalId,
  templateId,
  initialHtml,
}: {
  rentalId: string;
  templateId: string;
  initialHtml: string;
}) {
  const [html, setHtml] = useState(initialHtml);
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    finalizeContractAction,
    {},
  );

  return (
    <ActionForm action={formAction} className="space-y-4">
      <input type="hidden" name="rentalId" value={rentalId} />
      <input type="hidden" name="templateId" value={templateId} />
      <input type="hidden" name="html" value={html} />

      <p className="text-sm text-muted-foreground">
        Revise o contrato abaixo. Você pode ajustar o texto antes de gerar o
        PDF; o que estiver aqui será congelado no documento.
      </p>

      <RichTextEditor value={initialHtml} onChange={setHtml} />

      {state.error ? (
        <p className="text-sm text-destructive">{state.error}</p>
      ) : null}

      <div className="flex justify-end gap-2">
        <Button asChild variant="outline">
          <Link href={`/gestao/locacoes/${rentalId}`}>Cancelar</Link>
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Gerando PDF…" : "Gerar PDF e salvar"}
        </Button>
      </div>
    </ActionForm>
  );
}
