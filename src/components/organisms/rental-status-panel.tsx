"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/atoms/button";
import { RentalStatusBadge } from "@/components/molecules/rental-status-badge";
import { useRealtimeEvent } from "@/components/use-realtime";
import { changeRentalStatusAction } from "@/app/gestao/locacoes/actions";
import {
  RENTAL_STATUSES,
  canTransition,
  type RentalStatus,
} from "@/core/rentals/rental.entity";
import { rentalStatusLabel } from "@/lib/labels";
import type { ActionState } from "@/lib/action-result";

interface StatusChangedPayload {
  id: string;
  status: string;
}

export function RentalStatusPanel({
  rentalId,
  initialStatus,
}: {
  rentalId: string;
  initialStatus: RentalStatus;
}) {
  const [status, setStatus] = useState<RentalStatus>(initialStatus);
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    changeRentalStatusAction,
    {},
  );

  useRealtimeEvent<StatusChangedPayload>("rental.status_changed", (payload) => {
    if (payload.id === rentalId) setStatus(payload.status as RentalStatus);
  });

  const targets = RENTAL_STATUSES.filter(
    (s) => s !== status && canTransition(status, s),
  );

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <span className="text-sm text-muted-foreground">Status atual:</span>
        <RentalStatusBadge status={status} />
      </div>

      {targets.length > 0 ? (
        <form action={formAction} className="flex flex-wrap gap-2">
          <input type="hidden" name="rentalId" value={rentalId} />
          {targets.map((s) => (
            <Button
              key={s}
              type="submit"
              name="status"
              value={s}
              variant="outline"
              size="sm"
              disabled={pending}
            >
              → {rentalStatusLabel(s)}
            </Button>
          ))}
        </form>
      ) : (
        <p className="text-xs text-muted-foreground">
          Não há transições disponíveis a partir deste status.
        </p>
      )}

      {state.error ? (
        <p className="text-sm text-destructive">{state.error}</p>
      ) : null}
    </div>
  );
}
