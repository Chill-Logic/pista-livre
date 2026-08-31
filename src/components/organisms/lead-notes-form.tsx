"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import { Textarea } from "@/components/atoms/textarea";
import type { ActionState } from "@/lib/action-result";

type Action = (state: ActionState, fd: FormData) => Promise<ActionState>;

/** Observação persistente do lead (contexto/resumo, distinto da trilha). */
export function LeadNotesForm({
  leadId,
  notes,
  action,
}: {
  leadId: string;
  notes: string | null;
  action: Action;
}) {
  const router = useRouter();
  const [state, dispatch, pending] = useActionState<ActionState, FormData>(
    action,
    {},
  );

  useEffect(() => {
    if (state.ok) router.refresh();
  }, [state.ok, router]);

  return (
    <ActionForm action={dispatch} className="space-y-2">
      <input type="hidden" name="leadId" value={leadId} />
      <Textarea
        name="notes"
        defaultValue={notes ?? ""}
        rows={3}
        placeholder="Resumo/observações do lead"
      />
      {state.ok ? (
        <p className="text-xs text-success-foreground">Salvo.</p>
      ) : null}
      <div className="flex justify-end">
        <Button type="submit" size="sm" variant="outline" disabled={pending}>
          {pending ? "Salvando…" : "Salvar observação"}
        </Button>
      </div>
    </ActionForm>
  );
}
