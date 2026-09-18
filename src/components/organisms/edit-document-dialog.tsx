"use client";

import { useActionState, useEffect, useState } from "react";
import { ActionForm } from "@/components/molecules/action-form";
import { Pencil } from "lucide-react";
import { Button } from "@/components/atoms/button";
import { Input } from "@/components/atoms/input";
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
import { SelectField } from "@/components/molecules/select-field";
import { InputField } from "@/components/molecules/input-field";
import { updateDocumentAction } from "@/app/gestao/documents-actions";
import {
  FILE_ACCEPT,
  MAX_FILENAME_LENGTH,
  type DocumentOwnerType,
} from "@/core/documents/document.entity";
import type { ActionState } from "@/lib/action-result";

const DOCUMENT_ACCEPT = FILE_ACCEPT;

export function EditDocumentDialog({
  documentId,
  ownerType,
  ownerId,
  currentCategoryId,
  currentFilename,
  categories,
  inSignature = false,
}: {
  documentId: string;
  ownerType: DocumentOwnerType;
  ownerId: string;
  currentCategoryId?: string;
  currentFilename: string;
  categories: { id: string; name: string }[];
  /** Documento com pedido de assinatura: o arquivo não pode ser trocado. */
  inSignature?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    updateDocumentAction,
    {},
  );
  const [categoryId, setCategoryId] = useState(
    currentCategoryId ?? categories[0]?.id ?? "",
  );

  // Close the dialog once the update succeeds.
  useEffect(() => {
    if (state.ok) setOpen(false);
  }, [state.ok]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon" title="Editar">
          <Pencil className="h-4 w-4" />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Editar documento</DialogTitle>
          <DialogDescription>
            Altere o nome, o tipo ou substitua o arquivo.
          </DialogDescription>
        </DialogHeader>
        <ActionForm action={formAction} className="space-y-4">
          <input type="hidden" name="documentId" value={documentId} />
          <input type="hidden" name="ownerType" value={ownerType} />
          <input type="hidden" name="ownerId" value={ownerId} />

          <InputField
            label="Nome do arquivo"
            name="filename"
            defaultValue={currentFilename}
            maxLength={MAX_FILENAME_LENGTH}
            required
          />

          <SelectField
            label="Tipo"
            name="categoryId"
            value={categoryId}
            onValueChange={setCategoryId}
            options={categories.map((c) => ({ value: c.id, label: c.name }))}
          />

          {inSignature ? (
            <p className="rounded-md bg-secondary p-2 text-xs text-muted-foreground">
              Documento em assinatura — o arquivo não pode ser substituído, senão
              o que está aqui deixa de ser o que o signatário assinou. Nome e
              tipo seguem editáveis.
            </p>
          ) : (
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-muted-foreground">
                Substituir arquivo (opcional)
              </span>
              <Input
                type="file"
                name="file"
                accept={DOCUMENT_ACCEPT}
                className="cursor-pointer pt-1.5"
              />
            </div>
          )}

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
