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
import { deleteTemplateAction } from "@/app/gestao/modelos-contrato/actions";
import type { ActionState } from "@/lib/action-result";

export function DeleteTemplateButton({
  templateId,
  templateName,
}: {
  templateId: string;
  templateName: string;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    deleteTemplateAction,
    {},
  );

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="destructive">Excluir modelo</Button>
      </DialogTrigger>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Excluir {templateName}?</DialogTitle>
          <DialogDescription>
            Contratos já gerados não são afetados (guardam o próprio snapshot).
          </DialogDescription>
        </DialogHeader>
        <form action={formAction} className="space-y-3">
          <input type="hidden" name="templateId" value={templateId} />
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
