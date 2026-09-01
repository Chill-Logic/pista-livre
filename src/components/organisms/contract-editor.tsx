"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import { ActionForm } from "@/components/molecules/action-form";
import Link from "next/link";
import { Button } from "@/components/atoms/button";
import { Textarea } from "@/components/atoms/textarea";
import { RichTextEditor } from "@/components/molecules/rich-text-editor";
import {
  finalizeContractAction,
  personalizeContractAction,
  type PersonalizeState,
} from "@/app/gestao/contracts-actions";
import type { ActionState } from "@/lib/action-result";

/**
 * Editable contract preview. Loads the merged draft into a WYSIWYG editor; on
 * save it snapshots the (possibly edited) HTML and generates the PDF.
 *
 * Optionally (when `aiEnabled`) the operator can describe bespoke agreements and
 * have the AI rewrite the draft. The result drops into the editor for review —
 * nothing is saved until "Gerar PDF e salvar" (human-in-the-loop).
 */
export function ContractEditor({
  rentalId,
  templateId,
  initialHtml,
  aiEnabled = false,
}: {
  rentalId: string;
  templateId: string;
  initialHtml: string;
  aiEnabled?: boolean;
}) {
  const [html, setHtml] = useState(initialHtml);
  const [reload, setReload] = useState(0);
  const [instructions, setInstructions] = useState("");

  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    finalizeContractAction,
    {},
  );
  const [aiState, aiAction, aiPending] = useActionState<
    PersonalizeState,
    FormData
  >(personalizeContractAction, {});

  // When the AI returns new HTML, load it into the editor (once per result).
  const appliedRef = useRef<PersonalizeState | null>(null);
  useEffect(() => {
    if (aiState.ok && aiState.html && appliedRef.current !== aiState) {
      appliedRef.current = aiState;
      setHtml(aiState.html);
      setReload((n) => n + 1);
    }
  }, [aiState]);

  return (
    <div className="space-y-4">
      {aiEnabled ? (
        <form
          action={aiAction}
          className="space-y-2 rounded-lg border border-primary/30 bg-primary/5 p-3"
        >
          <input type="hidden" name="rentalId" value={rentalId} />
          <input type="hidden" name="html" value={html} />
          <div className="flex items-center gap-2 text-sm font-medium">
            <Sparkles className="h-4 w-4 text-primary" /> Personalizar com IA
          </div>
          <p className="text-xs text-muted-foreground">
            Descreva os acordos feitos com o cliente (caução, prazos, cláusulas
            extras…). A IA reescreve o contrato abaixo; você revisa antes de
            gerar o PDF.
          </p>
          <Textarea
            name="instructions"
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            rows={3}
            placeholder="Ex.: plano fidelidade de 30 meses; caução parcelada em 3x de R$ 217; carência de 7 dias para a 1ª cobrança."
          />
          {aiState.error ? (
            <p className="text-sm text-destructive">{aiState.error}</p>
          ) : null}
          <div className="flex justify-end">
            <Button
              type="submit"
              variant="outline"
              size="sm"
              disabled={aiPending || !instructions.trim()}
            >
              {aiPending ? "Personalizando…" : "Personalizar com IA"}
            </Button>
          </div>
        </form>
      ) : null}

      <ActionForm action={formAction} className="space-y-4">
        <input type="hidden" name="rentalId" value={rentalId} />
        <input type="hidden" name="templateId" value={templateId} />
        <input type="hidden" name="html" value={html} />

        <p className="text-sm text-muted-foreground">
          Revise o contrato abaixo. Você pode ajustar o texto antes de gerar o
          PDF; o que estiver aqui será congelado no documento.
        </p>

        <RichTextEditor value={html} onChange={setHtml} reload={reload} />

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
    </div>
  );
}
