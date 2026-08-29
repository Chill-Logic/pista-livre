"use client";

import { useActionState } from "react";
import { Button } from "@/components/atoms/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/atoms/dialog";
import { deleteInspectionAction } from "@/app/gestao/inspections-actions";
import type { ActionState } from "@/lib/action-result";

export function DeleteInspectionButton({
  inspectionId,
  vehicleId,
}: {
  inspectionId: string;
  vehicleId: string;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    deleteInspectionAction,
    {},
  );

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="destructive">Excluir vistoria</Button>
      </DialogTrigger>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Excluir vistoria?</DialogTitle>
          <DialogDescription>
            A vistoria e suas fotos serão removidas permanentemente.
          </DialogDescription>
        </DialogHeader>
        <form action={formAction} className="space-y-3">
          <input type="hidden" name="inspectionId" value={inspectionId} />
          <input type="hidden" name="vehicleId" value={vehicleId} />
          {state.error ? (
            <p className="text-sm text-destructive">{state.error}</p>
          ) : null}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Cancelar
              </Button>
            </DialogClose>
            <Button type="submit" variant="destructive" disabled={pending}>
              {pending ? "Excluindo…" : "Excluir"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
