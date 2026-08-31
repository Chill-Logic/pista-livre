"use client";

import { useActionState, useEffect, useRef } from "react";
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
} from "@/components/atoms/dialog";
import { LEAD_LOST_REASONS } from "@/core/crm/lead.entity";
import type { ActionState } from "@/lib/action-result";

type Action = (state: ActionState, fd: FormData) => Promise<ActionState>;

/**
 * Dialog CONTROLADO de "marcar como perdido" com motivos MAPEADOS (checkboxes)
 * + observação. Aberto pelo select de estágio (opção "Perdido"), padrão de CRM.
 */
export function LeadLostDialog({
  leadId,
  action,
  open,
  onOpenChange,
}: {
  leadId: string;
  action: Action;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [state, dispatch, pending] = useActionState<ActionState, FormData>(
    action,
    {},
  );
  const seen = useRef(state);

  useEffect(() => {
    if (state !== seen.current) {
      seen.current = state;
      if (state.ok) {
        onOpenChange(false);
        router.refresh();
      }
    }
  }, [state, router, onOpenChange]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Marcar como perdido</DialogTitle>
        </DialogHeader>
        <ActionForm action={dispatch} className="space-y-3">
          <input type="hidden" name="leadId" value={leadId} />
          <p className="text-sm text-muted-foreground">Motivo(s) da perda:</p>
          <div className="grid grid-cols-1 gap-2">
            {LEAD_LOST_REASONS.map((r) => (
              <label key={r.code} className="flex items-center gap-2 text-sm">
                <Checkbox name="reasons" value={r.code} />
                {r.label}
              </label>
            ))}
          </div>
          <Textarea name="note" rows={2} placeholder="Observação (opcional)" />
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
