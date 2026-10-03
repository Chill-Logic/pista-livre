"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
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
import type { ActionState } from "@/lib/action-result";
import {
  MAX_DOCUMENT_BYTES,
  type DocumentOwnerType,
} from "@/core/documents/document.entity";

type AttachAction = (
  state: ActionState,
  formData: FormData,
) => Promise<ActionState>;

interface Entry {
  id: string;
  file: File;
  categoryId: string;
  previewUrl: string | null;
  /** Marcado para virar um pedido de assinatura (só PDF). */
  signable: boolean;
}

/** Só PDF é assinável — é o único formato que emitimos para assinatura. */
function isPdf(file: File): boolean {
  return (
    file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")
  );
}

const MAX_MB = Math.round(MAX_DOCUMENT_BYTES / (1024 * 1024));

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Bulk document upload: a dropzone (click or drag). With `categories` it shows
 * a per-file type picker; with a pinned `categoryId` it hides the picker and
 * files all share that category (e.g. photos). On save, files are uploaded one
 * request at a time (each stays under the Server Actions body limit) with
 * progress, so big batches never trip the size cap.
 */
export function DocumentUploadDialog({
  ownerType,
  ownerId,
  accept,
  categories,
  categoryId,
  action = attachDocumentsAction,
  allowSignable = true,
  buttonLabel = "Anexar documentos",
  buttonVariant = "default",
  buttonSize = "default",
  title = "Anexar documentos",
  description = "Solte os arquivos ou clique para escolher. Depois defina o tipo de cada um e salve tudo de uma vez.",
}: {
  ownerType: DocumentOwnerType;
  ownerId: string;
  accept: string;
  categories?: { id: string; name: string }[];
  categoryId?: string;
  /** Server action to submit each file to (defaults to the /gestao one). */
  action?: AttachAction;
  /**
   * Mostra "assinável" nos PDFs. Só faz sentido com a action da gestão, que é
   * quem cria o pedido de assinatura — o portal do cliente passa `false`.
   */
  allowSignable?: boolean;
  buttonLabel?: string;
  buttonVariant?: "default" | "outline" | "ghost" | "secondary";
  buttonSize?: "default" | "sm";
  title?: string;
  description?: string;
}) {
  const router = useRouter();
  const pinned = categoryId != null;
  const defaultCategory = categoryId ?? categories?.[0]?.id ?? "";
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [dragging, setDragging] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const inputRef = useRef<HTMLInputElement>(null);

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
        previewUrl: file.type.startsWith("image/")
          ? URL.createObjectURL(file)
          : null,
        signable: false,
      })),
    ]);
  }

  function removeEntry(id: string) {
    setEntries((prev) => {
      const entry = prev.find((e) => e.id === id);
      if (entry?.previewUrl) URL.revokeObjectURL(entry.previewUrl);
      return prev.filter((e) => e.id !== id);
    });
  }

  function clearEntries() {
    setEntries((prev) => {
      prev.forEach((e) => e.previewUrl && URL.revokeObjectURL(e.previewUrl));
      return [];
    });
  }

  function setEntrySignable(id: string, signable: boolean) {
    setEntries((prev) =>
      prev.map((e) => (e.id === id ? { ...e, signable } : e)),
    );
  }

  function setEntryCategory(id: string, categoryId: string) {
    setEntries((prev) =>
      prev.map((e) => (e.id === id ? { ...e, categoryId } : e)),
    );
  }

  // Upload one file per request so a big batch never exceeds the Server
  // Actions body limit. Files that succeed are dropped from the list, so a
  // failure mid-way leaves only the pending ones for a retry.
  async function submit() {
    if (entries.length === 0 || pending) return;
    const queue = [...entries];
    setPending(true);
    setUploadError(null);
    setProgress({ done: 0, total: queue.length });

    for (let i = 0; i < queue.length; i++) {
      const entry = queue[i];
      const fd = new FormData();
      fd.set("ownerType", ownerType);
      fd.set("ownerId", ownerId);
      fd.append("files", entry.file);
      fd.append("categoryIds", entry.categoryId);
      fd.append("signable", entry.signable ? "1" : "0");

      const res = await action({}, fd);
      if (!res.ok) {
        setUploadError(
          `Falha em "${entry.file.name}": ${res.error ?? "erro ao enviar"}`,
        );
        setEntries((prev) => prev.filter((e) => !queue.slice(0, i).includes(e)));
        setPending(false);
        router.refresh();
        return;
      }
      setProgress({ done: i + 1, total: queue.length });
    }

    setPending(false);
    clearEntries();
    setOpen(false);
    router.refresh();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return; // don't close mid-upload
        setOpen(next);
        if (!next) {
          clearEntries();
          setLocalError(null);
          setUploadError(null);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant={buttonVariant} size={buttonSize}>
          {buttonLabel}
        </Button>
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
                {entry.previewUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={entry.previewUrl}
                    alt={entry.file.name}
                    className="h-10 w-10 shrink-0 rounded object-cover"
                  />
                ) : (
                  <FileText className="h-5 w-5 shrink-0 text-muted-foreground" />
                )}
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
                {allowSignable && isPdf(entry.file) ? (
                  <label
                    className="flex shrink-0 cursor-pointer items-center gap-1.5 text-xs"
                    title="Cria um pedido de assinatura em rascunho para este PDF"
                  >
                    <input
                      type="checkbox"
                      checked={entry.signable}
                      onChange={(e) =>
                        setEntrySignable(entry.id, e.target.checked)
                      }
                      className="h-4 w-4 rounded border-input"
                    />
                    Assinável
                  </label>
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

        {entries.some((e) => e.signable) ? (
          <p className="rounded-md bg-secondary p-2 text-xs text-muted-foreground">
            Os PDFs marcados como assináveis vão para{" "}
            <strong className="font-medium">Assinaturas</strong> como rascunho.
            Nada é enviado ao provedor agora — você ainda configura os
            signatários e solicita a assinatura.
          </p>
        ) : null}

        {localError ? (
          <p className="text-sm text-destructive">{localError}</p>
        ) : null}
        {uploadError ? (
          <p className="text-sm text-destructive">{uploadError}</p>
        ) : null}

        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline" disabled={pending}>
              Cancelar
            </Button>
          </DialogClose>
          <Button
            type="button"
            onClick={submit}
            disabled={entries.length === 0 || pending}
          >
            {pending
              ? `Enviando… (${progress.done}/${progress.total})`
              : `Salvar${entries.length ? ` (${entries.length})` : ""}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
