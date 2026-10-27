"use client";

import { useActionState } from "react";
import { Trash2 } from "lucide-react";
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
import { deleteChargeAction } from "@/app/gestao/locacoes/actions";
import type { ActionState } from "@/lib/action-result";

export function DeleteChargeButton({
  paymentId,
  rentalId,
  paid = false,
}: {
  paymentId: string;
  rentalId: string;
  /** Cobrança fora do Asaas já paga: apagar o lançamento é só local. */
  paid?: boolean;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    deleteChargeAction,
    {},
  );

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          title="Excluir cobrança"
          className="text-muted-foreground hover:text-destructive"
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Excluir cobrança?</DialogTitle>
          <DialogDescription>
            {paid
              ? "O recebimento lançado e os comprovantes anexados serão apagados. Use quando o lançamento foi feito por engano."
              : "A cobrança será removida no Asaas e aqui. Só é possível excluir cobranças não pagas."}
          </DialogDescription>
        </DialogHeader>
        <form action={formAction} className="space-y-3">
          <input type="hidden" name="paymentId" value={paymentId} />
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
