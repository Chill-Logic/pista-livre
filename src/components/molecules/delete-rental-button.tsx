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
import { deleteRentalAction } from "@/app/gestao/locacoes/actions";
import type { ActionState } from "@/lib/action-result";

export function DeleteRentalButton({
  rentalId,
  rentalCode,
}: {
  rentalId: string;
  rentalCode: string;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    deleteRentalAction,
    {},
  );

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="destructive">Excluir locação</Button>
      </DialogTrigger>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Excluir {rentalCode}?</DialogTitle>
          <DialogDescription>
            Esta ação não pode ser desfeita. A locação e seus documentos serão
            removidos permanentemente.
          </DialogDescription>
        </DialogHeader>
        <form action={formAction} className="space-y-3">
          <input type="hidden" name="rentalId" value={rentalId} />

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
