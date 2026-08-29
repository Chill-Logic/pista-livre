"use client";

import { useActionState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/atoms/button";
import { deleteRequirementAction } from "@/app/gestao/modelos-vistoria/actions";
import type { ActionState } from "@/lib/action-result";

export function DeleteRequirementButton({
  requirementId,
  vehicleTypeId,
}: {
  requirementId: string;
  vehicleTypeId: string;
}) {
  const [, formAction, pending] = useActionState<ActionState, FormData>(
    deleteRequirementAction,
    {},
  );

  return (
    <form action={formAction}>
      <input type="hidden" name="requirementId" value={requirementId} />
      <input type="hidden" name="vehicleTypeId" value={vehicleTypeId} />
      <Button
        type="submit"
        variant="ghost"
        size="icon"
        title="Remover item"
        className="text-muted-foreground hover:text-destructive"
        disabled={pending}
      >
        <Trash2 className="h-4 w-4" />
      </Button>
    </form>
  );
}
