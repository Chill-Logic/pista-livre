"use client";

import { useActionState } from "react";
import { Link2 } from "lucide-react";
import { Button } from "@/components/atoms/button";
import { ActionForm } from "@/components/molecules/action-form";
import { createQuestionnaireLinkAction } from "@/app/gestao/crm/actions";
import type { ActionState } from "@/lib/action-result";

/** Gera o link do questionário deste lead (o que o SDR cola no WhatsApp). */
export function QuestionnaireLinkButton({ leadId }: { leadId: string }) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    createQuestionnaireLinkAction,
    {},
  );

  return (
    <ActionForm action={formAction}>
      <input type="hidden" name="leadId" value={leadId} />
      <Button type="submit" size="sm" disabled={pending}>
        <Link2 className="mr-1 h-3.5 w-3.5" />
        {pending ? "Gerando…" : "Gerar link do questionário"}
      </Button>
      {state.error ? (
        <p className="mt-2 text-xs text-destructive">{state.error}</p>
      ) : null}
    </ActionForm>
  );
}
