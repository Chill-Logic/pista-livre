"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { FileText, Lock, PenLine, Trash2 } from "lucide-react";
import { Card } from "@/components/atoms/card";
import { Checkbox } from "@/components/atoms/checkbox";
import { Button } from "@/components/atoms/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/atoms/dialog";
import { cn } from "@/lib/utils";
import { FileViewDownload } from "@/components/molecules/file-view-download";
import { DeleteDocumentButton } from "@/components/molecules/delete-document-button";
import { MakeSignableButton } from "@/components/molecules/make-signable-button";
import { EditDocumentDialog } from "@/components/organisms/edit-document-dialog";
import { formatBytes, formatDate } from "@/lib/format";
import { signatureRequestStatusLabel } from "@/lib/labels";
import { deleteDocumentsAction } from "@/app/gestao/documents-actions";
import type { Document, DocumentOwnerType } from "@/core/documents/document.entity";

/**
 * Document list with multi-select delete. Each row keeps its own view/download,
 * edit and single-delete actions; selecting rows reveals a bulk-delete toolbar.
 */
export function DocumentsList({
  documents,
  ownerType,
  ownerId,
  categories,
  signatures = [],
  emptyText = "Nenhum documento anexado ainda.",
}: {
  documents: Document[];
  ownerType: DocumentOwnerType;
  ownerId: string;
  categories: { id: string; name: string }[];
  /**
   * Documentos com pedido de assinatura. Eles continuam visíveis aqui (é a
   * superfície de gestão), mas NÃO podem ser excluídos: a FK do pedido é
   * CASCADE, então apagar o PDF levaria o pedido — e o histórico de quem
   * assinou — junto.
   */
  signatures?: { documentId: string; requestId: string; status: string }[];
  emptyText?: string;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const signatureByDoc = useMemo(
    () => new Map(signatures.map((s) => [s.documentId, s])),
    [signatures],
  );
  // Só o que é excluível entra na seleção (inclusive no "selecionar todos").
  const ids = useMemo(
    () => documents.filter((d) => !signatureByDoc.has(d.id)).map((d) => d.id),
    [documents, signatureByDoc],
  );
  const allSelected = ids.length > 0 && ids.every((id) => selected.has(id));
  const someSelected = selected.size > 0 && !allSelected;

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setSelected(allSelected ? new Set() : new Set(ids));
  }

  async function confirmDelete() {
    if (selected.size === 0 || pending) return;
    setPending(true);
    setError(null);
    const fd = new FormData();
    fd.set("ownerType", ownerType);
    fd.set("ownerId", ownerId);
    for (const id of selected) fd.append("documentIds", id);

    const res = await deleteDocumentsAction({}, fd);
    setPending(false);
    if (!res.ok) {
      setError(res.error ?? "Erro ao excluir");
      return;
    }
    setSelected(new Set());
    setConfirmOpen(false);
    router.refresh();
  }

  if (documents.length === 0) {
    return <p className="text-sm text-muted-foreground">{emptyText}</p>;
  }

  return (
    <>
      <Card className="divide-y divide-border overflow-hidden">
        {/* Selection toolbar */}
        <div className="flex items-center gap-3 px-4 py-2.5">
          <Checkbox
            checked={allSelected}
            indeterminate={someSelected}
            onChange={toggleAll}
            aria-label="Selecionar todos"
          />
          <span className="flex-1 text-xs text-muted-foreground">
            {selected.size > 0
              ? `${selected.size} selecionado${selected.size > 1 ? "s" : ""}`
              : "Selecionar"}
          </span>
          {selected.size > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 gap-1.5 text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={() => setConfirmOpen(true)}
            >
              <Trash2 className="h-4 w-4" />
              Excluir selecionados
            </Button>
          ) : null}
        </div>

        {documents.map((doc) => {
          const checked = selected.has(doc.id);
          const signature = signatureByDoc.get(doc.id);
          return (
            <div
              key={doc.id}
              className={cn(
                "flex items-center gap-3 px-4 py-3 transition-colors",
                checked ? "bg-primary/5" : "hover:bg-muted/50",
              )}
            >
              <Checkbox
                checked={checked}
                onChange={() => toggle(doc.id)}
                disabled={!!signature}
                aria-label={`Selecionar ${doc.filename}`}
              />
              <FileText className="h-5 w-5 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{doc.filename}</p>
                <p className="text-xs text-muted-foreground">
                  {doc.category?.name ? `${doc.category.name} · ` : ""}
                  {formatBytes(doc.size)} ·{" "}
                  {formatDate(doc.createdAt)}
                </p>
                {signature ? (
                  <Link
                    href={`/gestao/assinaturas/${signature.requestId}`}
                    className="mt-1 inline-flex items-center gap-1 text-xs text-primary hover:underline"
                  >
                    <PenLine className="h-3 w-3" />
                    {signatureRequestStatusLabel(signature.status)} — ver pedido
                  </Link>
                ) : null}
              </div>
              <div className="flex items-center gap-1">
                <FileViewDownload url={doc.url} filename={doc.filename} />
                <MakeSignableButton
                  documentId={doc.id}
                  contentType={doc.contentType}
                  filename={doc.filename}
                />
                <EditDocumentDialog
                  documentId={doc.id}
                  ownerType={ownerType}
                  ownerId={ownerId}
                  currentCategoryId={doc.category?.id}
                  currentFilename={doc.filename}
                  categories={categories}
                  inSignature={!!signature}
                />
                {signature ? (
                  // Excluir daqui levaria o pedido de assinatura junto (FK
                  // CASCADE). O caminho é encerrar o pedido primeiro.
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled
                    aria-label="Não é possível excluir: documento em assinatura"
                    title="Documento em assinatura — encerre o pedido antes de excluir."
                  >
                    <Lock className="h-4 w-4" />
                  </Button>
                ) : (
                  <DeleteDocumentButton
                    documentId={doc.id}
                    ownerType={ownerType}
                    ownerId={ownerId}
                  />
                )}
              </div>
            </div>
          );
        })}
      </Card>

      {/* Bulk delete confirmation */}
      <Dialog
        open={confirmOpen}
        onOpenChange={(next) => {
          if (pending) return;
          setConfirmOpen(next);
          if (!next) setError(null);
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>
              Excluir {selected.size} documento{selected.size > 1 ? "s" : ""}?
            </DialogTitle>
            <DialogDescription>
              Esta ação não pode ser desfeita. Os arquivos serão removidos
              permanentemente.
            </DialogDescription>
          </DialogHeader>

          {error ? <p className="text-sm text-destructive">{error}</p> : null}

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={pending}>
                Cancelar
              </Button>
            </DialogClose>
            <Button
              type="button"
              variant="destructive"
              onClick={confirmDelete}
              disabled={pending}
            >
              {pending ? "Excluindo…" : "Excluir"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
