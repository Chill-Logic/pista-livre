"use client";

import {
  useActionState,
  useEffect,
  useRef,
  useState,
  useTransition,
} from "react";
import { FileText, UploadCloud, X } from "lucide-react";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/atoms/select";
import { cn } from "@/lib/utils";
import { attachDocumentsAction } from "@/app/gestao/documents-actions";
import {
  MAX_DOCUMENT_BYTES,
  type DocumentOwnerType,
} from "@/core/documents/document.entity";
import type { ActionState } from "@/lib/action-result";

interface Entry {
  id: string;
  file: File;
  categoryId: string;
}

const MAX_MB = Math.round(MAX_DOCUMENT_BYTES / (1024 * 1024));

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Bulk document upload: a dropzone (click or drag). With `categories` it shows
 * a per-file type picker; with a pinned `categoryId` it hides the picker and
 * files all share that category (e.g. photos). On save, everything is attached
 * in one shot.
 */
export function DocumentUploadDialog({
  ownerType,
  ownerId,
  accept,
  categories,
  categoryId,
  buttonLabel = "Anexar documentos",
  title = "Anexar documentos",
  description = "Solte os arquivos ou clique para escolher. Depois defina o tipo de cada um e salve tudo de uma vez.",
}: {
  ownerType: DocumentOwnerType;
  ownerId: string;
  accept: string;
  categories?: { id: string; name: string }[];
  categoryId?: string;
  buttonLabel?: string;
  title?: string;
  description?: string;
}) {
  const pinned = categoryId != null;
  const defaultCategory = categoryId ?? categories?.[0]?.id ?? "";
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [dragging, setDragging] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [isPending, startTransition] = useTransition();

  const [state, formAction] = useActionState<ActionState, FormData>(
    attachDocumentsAction,
    {},
  );

  // Close and reset once the batch succeeds.
  useEffect(() => {
    if (state.ok) {
      setOpen(false);
      setEntries([]);
      setLocalError(null);
    }
  }, [state.ok]);

  function addFiles(fileList: FileList | File[]) {
    const incoming = Array.from(fileList);
    const tooBig = incoming.filter((f) => f.size > MAX_DOCUMENT_BYTES);
    const accepted = incoming.filter((f) => f.size <= MAX_DOCUMENT_BYTES);

    setLocalError(
      tooBig.length > 0
        ? `Ignorado(s) por passar de ${MAX_MB}MB: ${tooBig
            .map((f) => f.name)
            .join(", ")}`
        : null,
    );

    if (accepted.length === 0) return;
    setEntries((prev) => [
      ...prev,
      ...accepted.map((file) => ({
        id: crypto.randomUUID(),
        file,
        categoryId: defaultCategory,
      })),
    ]);
  }

  function removeEntry(id: string) {
    setEntries((prev) => prev.filter((e) => e.id !== id));
  }

  function setEntryCategory(id: string, categoryId: string) {
    setEntries((prev) =>
      prev.map((e) => (e.id === id ? { ...e, categoryId } : e)),
    );
  }

  function submit() {
    if (entries.length === 0) return;
    const fd = new FormData();
    fd.set("ownerType", ownerType);
    fd.set("ownerId", ownerId);
    for (const entry of entries) {
      fd.append("files", entry.file);
      fd.append("categoryIds", entry.categoryId);
    }
    startTransition(() => formAction(fd));
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setEntries([]);
          setLocalError(null);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button>{buttonLabel}</Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {/* Dropzone */}
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
          }}
          className={cn(
            "flex w-full flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-8 text-center transition-colors",
            dragging
              ? "border-primary bg-primary/5"
              : "border-border hover:border-primary/50 hover:bg-accent",
          )}
        >
          <UploadCloud className="h-8 w-8 text-muted-foreground" />
          <span className="text-sm font-medium">
            Arraste arquivos aqui ou clique para escolher
          </span>
          <span className="text-xs text-muted-foreground">
            Imagens e PDF, até {MAX_MB}MB cada
          </span>
        </button>
        <input
          ref={inputRef}
          type="file"
          accept={accept}
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) addFiles(e.target.files);
            e.target.value = "";
          }}
        />

        {/* Selected files */}
        {entries.length > 0 ? (
          <ul className="max-h-64 space-y-2 overflow-y-auto">
            {entries.map((entry) => (
              <li
                key={entry.id}
                className="flex items-center gap-3 rounded-lg border p-2.5"
              >
                <FileText className="h-5 w-5 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {entry.file.name}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatSize(entry.file.size)}
                  </p>
                </div>
                {!pinned && categories ? (
                  <div className="w-40 shrink-0">
                    <Select
                      value={entry.categoryId}
                      onValueChange={(v) => setEntryCategory(entry.id, v)}
                    >
                      <SelectTrigger className="h-9">
                        <SelectValue placeholder="Tipo" />
                      </SelectTrigger>
                      <SelectContent>
                        {categories.map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  title="Remover"
                  aria-label={`Remover ${entry.file.name}`}
                  onClick={() => removeEntry(entry.id)}
                >
                  <X className="h-4 w-4" />
                </Button>
              </li>
            ))}
          </ul>
        ) : null}

        {localError ? (
          <p className="text-sm text-destructive">{localError}</p>
        ) : null}
        {state.error ? (
          <p className="text-sm text-destructive">{state.error}</p>
        ) : null}

        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline">
              Cancelar
            </Button>
          </DialogClose>
          <Button
            type="button"
            onClick={submit}
            disabled={entries.length === 0 || isPending}
          >
            {isPending
              ? "Enviando…"
              : `Salvar${entries.length ? ` (${entries.length})` : ""}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
