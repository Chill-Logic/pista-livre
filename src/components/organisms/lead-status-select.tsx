"use client";

import { useActionState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/atoms/select";
import { LEAD_STATUSES, type LeadStatus } from "@/core/crm/lead.entity";
import { leadStatusLabel } from "@/lib/labels";
import type { ActionState } from "@/lib/action-result";

type Action = (state: ActionState, fd: FormData) => Promise<ActionState>;

/** Inline status change — submits on select, refreshes the pipeline. */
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
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.ok) router.refresh();
  }, [state.ok, router]);

  return (
    <form ref={formRef} action={dispatch}>
      <input type="hidden" name="leadId" value={leadId} />
      <Select
        name="status"
        defaultValue={status}
        disabled={pending}
        onValueChange={() => formRef.current?.requestSubmit()}
      >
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
    </form>
  );
}
