"use client";

import { useActionState, useEffect, useRef, useState } from "react";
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
  const [type, setType] = useState("CALL");
  const [note, setNote] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  // Detecta CADA sucesso pela troca de referência do state (state.ok fica true
  // entre submits, então não serve como dep p/ resetar toda vez).
  const seen = useRef(state);

  useEffect(() => {
    if (state !== seen.current) {
      seen.current = state;
      if (state.ok) {
        setType("CALL");
        setNote("");
        if (fileRef.current) fileRef.current.value = "";
        router.refresh();
      }
    }
  }, [state, router]);

  return (
    <ActionForm action={dispatch} className="space-y-3">
      <input type="hidden" name="leadId" value={leadId} />
      <SelectField
        label="Tipo"
        name="type"
        value={type}
        onValueChange={setType}
        options={SDR_ACTIVITY_TYPES.map((t) => ({
          value: t,
          label: leadActivityTypeLabel(t),
        }))}
      />
      <Textarea
        name="note"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="O que rolou? (ex.: ligou, não atendeu; combinou de mandar docs)"
        rows={2}
      />
      <div>
        <label className="text-xs text-muted-foreground">
          Anexos (opcional)
        </label>
        <input
          ref={fileRef}
          type="file"
          name="files"
          multiple
          accept="image/*,application/pdf"
          className="mt-1 block w-full text-sm text-muted-foreground file:mr-3 file:rounded-md file:border-0 file:bg-muted file:px-3 file:py-1.5 file:text-sm file:font-medium hover:file:bg-muted/70"
        />
      </div>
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
