"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PencilLine } from "lucide-react";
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
import { InputField } from "@/components/molecules/input-field";
import { ActionForm } from "@/components/molecules/action-form";
import { renameDocumentAction } from "@/app/gestao/documents-actions";
import { MAX_FILENAME_LENGTH } from "@/core/documents/document.entity";
import type { ActionState } from "@/lib/action-result";
import type { DocumentOwnerType } from "@/core/documents/document.entity";

/**
 * Renomeia um anexo. Para as listas que só mostram ver/baixar (contratos, CRLV,
 * busca de documentos, anexos do CRM) — onde não cabe o diálogo de edição
 * completo. A extensão é preservada no servidor; o `router.refresh()` cobre as
 * telas que espelham o documento de outro dono (ex.: CRLV na locação).
 */
export function RenameDocumentButton({
  documentId,
  ownerType,
  ownerId,
  filename,
}: {
  documentId: string;
  ownerType: DocumentOwnerType;
  ownerId: string;
  filename: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    renameDocumentAction,
    {},
  );

  useEffect(() => {
    if (state.ok) {
      setOpen(false);
      router.refresh();
    }
  }, [state.ok, router]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon" title="Renomear">
          <PencilLine className="h-4 w-4" />
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Renomear arquivo</DialogTitle>
          <DialogDescription>
            A extensão do arquivo é mantida automaticamente.
          </DialogDescription>
        </DialogHeader>
        <ActionForm action={formAction} className="space-y-4">
          <input type="hidden" name="documentId" value={documentId} />
          <input type="hidden" name="ownerType" value={ownerType} />
          <input type="hidden" name="ownerId" value={ownerId} />

          <InputField
            label="Nome do arquivo"
            name="filename"
            defaultValue={filename}
            maxLength={MAX_FILENAME_LENGTH}
            autoFocus
            required
          />

          {state.error ? (
            <p className="text-sm text-destructive">{state.error}</p>
          ) : null}

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Cancelar
              </Button>
            </DialogClose>
            <Button type="submit" disabled={pending}>
              {pending ? "Salvando…" : "Salvar"}
            </Button>
          </DialogFooter>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
