"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/atoms/button";
import { StatusBadge } from "@/components/molecules/status-badge";
import { useRealtimeEvent } from "@/components/use-realtime";
import { changeStatusAction } from "@/app/gestao/veiculos/actions";
import { VEHICLE_STATUSES } from "@/core/vehicles/vehicle.entity";
import { vehicleStatusLabel } from "@/lib/labels";
import type { ActionState } from "@/lib/action-result";

interface StatusChangedPayload {
  id: string;
  status: string;
}

export function VehicleStatusPanel({
  vehicleId,
  initialStatus,
}: {
  vehicleId: string;
  initialStatus: string;
}) {
  const [status, setStatus] = useState(initialStatus);
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    changeStatusAction,
    {},
  );

  // Reflect changes pushed over WebSocket (including from other users) instantly.
  useRealtimeEvent<StatusChangedPayload>("vehicle.status_changed", (payload) => {
    if (payload.id === vehicleId) setStatus(payload.status);
  });

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <span className="text-sm text-muted-foreground">Status atual:</span>
        <StatusBadge status={status} />
      </div>

      <form action={formAction} className="flex flex-wrap gap-2">
        <input type="hidden" name="vehicleId" value={vehicleId} />
        {VEHICLE_STATUSES.filter((s) => s !== status).map((s) => (
          <Button
            key={s}
            type="submit"
            name="status"
            value={s}
            variant="outline"
            size="sm"
            disabled={pending}
          >
            → {vehicleStatusLabel(s)}
          </Button>
        ))}
      </form>

      {state.error ? (
        <p className="text-sm text-destructive">{state.error}</p>
      ) : null}
    </div>
  );
}
