"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import { SelectField } from "@/components/molecules/select-field";
import { Textarea } from "@/components/atoms/textarea";
import { SDR_ACTIVITY_TYPES } from "@/core/crm/lead.entity";
import { leadActivityTypeLabel } from "@/lib/labels";
import type { ActionState } from "@/lib/action-result";

type Action = (state: ActionState, fd: FormData) => Promise<ActionState>;

/** Registra uma atividade do SDR (ligação, tentativa, etc.) na trilha do lead. */
export function LeadActivityForm({
  leadId,
  action,
}: {
  leadId: string;
  action: Action;
}) {
  const router = useRouter();
  const [state, dispatch, pending] = useActionState<ActionState, FormData>(
    action,
    {},
  );
  const [key, setKey] = useState(0);

  useEffect(() => {
    if (state.ok) {
      setKey((k) => k + 1); // remonta p/ limpar os campos
      router.refresh();
    }
  }, [state.ok, router]);

  return (
    <ActionForm key={key} action={dispatch} className="space-y-3">
      <input type="hidden" name="leadId" value={leadId} />
      <SelectField
        label="Tipo"
        name="type"
        defaultValue="CALL"
        options={SDR_ACTIVITY_TYPES.map((t) => ({
          value: t,
          label: leadActivityTypeLabel(t),
        }))}
      />
      <Textarea
        name="note"
        placeholder="O que rolou? (ex.: ligou, não atendeu; combinou de mandar docs)"
        rows={2}
      />
      {state.error ? (
        <p className="text-sm text-destructive">{state.error}</p>
      ) : null}
      <div className="flex justify-end">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Registrando…" : "Registrar atividade"}
        </Button>
      </div>
    </ActionForm>
  );
}
