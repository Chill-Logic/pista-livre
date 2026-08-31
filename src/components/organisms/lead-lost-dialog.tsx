"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import { Checkbox } from "@/components/atoms/checkbox";
import { Textarea } from "@/components/atoms/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/atoms/dialog";
import { LEAD_LOST_REASONS } from "@/core/crm/lead.entity";
import type { ActionState } from "@/lib/action-result";

type Action = (state: ActionState, fd: FormData) => Promise<ActionState>;

/** Marcar lead como perdido com motivos MAPEADOS (checkboxes) + observação. */
export function LeadLostDialog({
  leadId,
  action,
}: {
  leadId: string;
  action: Action;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, dispatch, pending] = useActionState<ActionState, FormData>(
    action,
    {},
  );

  useEffect(() => {
    if (state.ok) {
      setOpen(false);
      router.refresh();
    }
  }, [state.ok, router]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="destructive" size="sm">
          Marcar como perdido
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Marcar como perdido</DialogTitle>
        </DialogHeader>
        <ActionForm action={dispatch} className="space-y-3">
          <input type="hidden" name="leadId" value={leadId} />
          <p className="text-sm text-muted-foreground">
            Motivo(s) da perda:
          </p>
          <div className="grid grid-cols-1 gap-2">
            {LEAD_LOST_REASONS.map((r) => (
              <label key={r.code} className="flex items-center gap-2 text-sm">
                <Checkbox name="reasons" value={r.code} />
                {r.label}
              </label>
            ))}
          </div>
          <Textarea
            name="note"
            rows={2}
            placeholder="Observação (opcional)"
          />
          {state.error ? (
            <p className="text-sm text-destructive">{state.error}</p>
          ) : null}
          <div className="flex justify-end">
            <Button type="submit" variant="destructive" disabled={pending}>
              {pending ? "Salvando…" : "Confirmar perda"}
            </Button>
          </div>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
