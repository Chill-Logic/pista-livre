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
import { LeadLostDialog } from "@/components/organisms/lead-lost-dialog";
import { LEAD_STATUSES, type LeadStatus } from "@/core/crm/lead.entity";
import { leadStatusLabel } from "@/lib/labels";
import type { ActionState } from "@/lib/action-result";

type Action = (state: ActionState, fd: FormData) => Promise<ActionState>;

/**
 * Mudança de estágio inline. "Perdido" fica no próprio dropdown (padrão de CRM)
 * e abre o dialog de motivos; os demais estágios disparam a action uma vez via
 * dispatch(FormData) — otimista, sincroniza no refresh.
 */
export function LeadStatusSelect({
  leadId,
  status,
  action,
  lostAction,
}: {
  leadId: string;
  status: LeadStatus;
  action: Action;
  lostAction: Action;
}) {
  const router = useRouter();
  const [state, dispatch, pending] = useActionState<ActionState, FormData>(
    action,
    {},
  );
  const [value, setValue] = useState<LeadStatus>(status);
  const [lostOpen, setLostOpen] = useState(false);

  useEffect(() => setValue(status), [status]);
  useEffect(() => {
    if (state.ok) router.refresh();
  }, [state.ok, router]);

  function onChange(v: string) {
    if (v === value) return;
    if (v === "LOST") {
      setLostOpen(true); // não muda o valor até confirmar o motivo
      return;
    }
    setValue(v as LeadStatus); // otimista
    const fd = new FormData();
    fd.set("leadId", leadId);
    fd.set("status", v);
    dispatch(fd);
  }

  return (
    <>
      <Select value={value} onValueChange={onChange} disabled={pending}>
        <SelectTrigger className="h-8 w-[150px]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {LEAD_STATUSES.map((s) => (
            <SelectItem key={s} value={s}>
              {leadStatusLabel(s)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <LeadLostDialog
        leadId={leadId}
        action={lostAction}
        open={lostOpen}
        onOpenChange={setLostOpen}
      />
    </>
  );
}
