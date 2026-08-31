"use client";

import { useActionState, useEffect, useState } from "react";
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
 * Dispara a action UMA vez via dispatch(FormData) — sem form/requestSubmit
 * (que causava submit duplo). Otimista + sincroniza com o servidor no refresh. */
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

  // Sincroniza com o valor do servidor após o refresh.
  useEffect(() => setValue(status), [status]);
  useEffect(() => {
    if (state.ok) router.refresh();
  }, [state.ok, router]);

  function onChange(v: string) {
    if (v === value) return;
    setValue(v as LeadStatus); // otimista
    const fd = new FormData();
    fd.set("leadId", leadId);
    fd.set("status", v);
    dispatch(fd);
  }

  return (
    <Select value={value} onValueChange={onChange} disabled={pending}>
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
  );
}
