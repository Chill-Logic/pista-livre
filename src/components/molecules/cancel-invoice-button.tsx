"use client";

import { useActionState } from "react";
import { Ban } from "lucide-react";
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
import { cancelInvoiceAction } from "@/app/gestao/locacoes/actions";
import type { ActionState } from "@/lib/action-result";

export function CancelInvoiceButton({
  invoiceId,
  rentalId,
}: {
  invoiceId: string;
  rentalId: string;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    cancelInvoiceAction,
    {},
  );

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          title="Cancelar NF"
          className="text-muted-foreground hover:text-destructive"
        >
          <Ban className="h-4 w-4" />
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Cancelar nota fiscal?</DialogTitle>
          <DialogDescription>
            A nota será cancelada no Asaas. Essa ação é definitiva.
          </DialogDescription>
        </DialogHeader>
        <form action={formAction} className="space-y-3">
          <input type="hidden" name="invoiceId" value={invoiceId} />
          <input type="hidden" name="rentalId" value={rentalId} />
          {state.error ? (
            <p className="text-sm text-destructive">{state.error}</p>
          ) : null}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Voltar
              </Button>
            </DialogClose>
            <Button type="submit" variant="destructive" disabled={pending}>
              {pending ? "Cancelando…" : "Cancelar NF"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
