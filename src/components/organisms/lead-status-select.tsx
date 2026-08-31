"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/atoms/select";
import {
  SELECTABLE_LEAD_STATUSES,
  type LeadStatus,
} from "@/core/crm/lead.entity";
import { leadStatusLabel } from "@/lib/labels";
import type { ActionState } from "@/lib/action-result";

type Action = (state: ActionState, fd: FormData) => Promise<ActionState>;

/** Inline stage change (estágios ativos + ganho; LOST tem botão próprio).
 * Controlado + sincroniza com o servidor após o refresh (mostra o atual). */
export function LeadStatusSelect({
  leadId,
  status,
  action,
}: {
  leadId: string;
  status: LeadStatus;
  action: Action;
}) {
  const router = useRouter();
  const [state, dispatch, pending] = useActionState<ActionState, FormData>(
    action,
    {},
  );
  const [value, setValue] = useState<LeadStatus>(status);
  const formRef = useRef<HTMLFormElement>(null);

  // Sincroniza com o valor vindo do servidor (após refresh/re-render).
  useEffect(() => setValue(status), [status]);

  useEffect(() => {
    if (state.ok) router.refresh();
  }, [state.ok, router]);

  return (
    <form ref={formRef} action={dispatch}>
      <input type="hidden" name="leadId" value={leadId} />
      <input type="hidden" name="status" value={value} />
      <Select
        value={value}
        disabled={pending}
        onValueChange={(v) => {
          setValue(v as LeadStatus);
          // deixa o hidden atualizar antes de submeter
          requestAnimationFrame(() => formRef.current?.requestSubmit());
        }}
      >
        <SelectTrigger className="h-8 w-[150px]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {SELECTABLE_LEAD_STATUSES.map((s) => (
            <SelectItem key={s} value={s}>
              {leadStatusLabel(s)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </form>
  );
}
