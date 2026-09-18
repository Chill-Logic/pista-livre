"use client";

import { useActionState, useEffect, useState } from "react";
import { FileText } from "lucide-react";
import { Button } from "@/components/atoms/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/atoms/dialog";
import { ActionForm } from "@/components/molecules/action-form";
import {
  SearchCombobox,
  type SearchOption,
} from "@/components/molecules/search-combobox";
import { importEnvelopeAction } from "@/app/gestao/assinaturas/actions";
import type { ActionState } from "@/lib/action-result";

export interface LinkableDocument {
  id: string;
  label: string;
  /** Contexto do documento (a que locação/cliente ele pertence). */
  hint?: string;
}

export interface RemoteDocument {
  id: string;
  filename: string;
  status: string;
}

/**
 * Vincula um envelope do provedor a PDFs nossos.
 *
 * O mapeamento é DOCUMENTO A DOCUMENTO: um envelope pode conter vários, e cada
 * um vira um pedido aqui. Documento deixado sem PDF simplesmente não é
 * vinculado — dá para trazer só os que interessam.
 *
 * Status e signatários não são escolhidos aqui; o servidor relê tudo do provedor.
 */
export function LinkEnvelopeDialog({
  externalId,
  envelopeName,
  envelopeStatus,
  remoteDocuments,
  documents,
}: {
  externalId: string;
  envelopeName: string;
  envelopeStatus: string;
  remoteDocuments: RemoteDocument[];
  documents: LinkableDocument[];
}) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    importEnvelopeAction,
    {},
  );

  useEffect(() => {
    if (state.ok) setOpen(false);
  }, [state.ok]);

  const chosenCount = Object.values(picked).filter(Boolean).length;
  // Um PDF nosso só pode atender um documento do envelope.
  const taken = new Set(Object.values(picked).filter(Boolean));

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          Vincular
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Vincular envelope</DialogTitle>
          <DialogDescription>
            <strong className="font-medium">{envelopeName}</strong> (
            {envelopeStatus}) tem{" "}
            {remoteDocuments.length === 1
              ? "1 documento"
              : `${remoteDocuments.length} documentos`}
            . Escolha o PDF daqui que corresponde a cada um — quem ficar em
            branco não é vinculado. O status e os signatários vêm do Clicksign;
            nada é reenviado.
          </DialogDescription>
        </DialogHeader>

        <ActionForm action={formAction} className="space-y-4">
          <input type="hidden" name="externalId" value={externalId} />

          {remoteDocuments.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Este envelope não tem documentos.
            </p>
          ) : (
            <ul className="space-y-3">
              {remoteDocuments.map((remote) => {
                const value = picked[remote.id] ?? "";
                const options: SearchOption[] = documents
                  .filter((d) => d.id === value || !taken.has(d.id))
                  .map((d) => ({ id: d.id, label: d.label, hint: d.hint }));
                return (
                  <li
                    key={remote.id}
                    className="space-y-2 rounded-lg border border-border p-3"
                  >
                    <div className="flex items-start gap-2">
                      <FileText className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                      <div className="min-w-0">
                        <p className="break-words text-sm font-medium">
                          {remote.filename}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          no Clicksign · {remote.status}
                        </p>
                      </div>
                    </div>
                    <input
                      type="hidden"
                      name="remoteDocumentId"
                      value={remote.id}
                    />
                    <SearchCombobox
                      name="documentId"
                      options={options}
                      value={value}
                      onChange={(id) =>
                        setPicked((prev) => ({ ...prev, [remote.id]: id }))
                      }
                      placeholder="PDF correspondente aqui…"
                      searchPlaceholder="Buscar por nome do arquivo ou dono…"
                      emptyLabel="Nenhum PDF disponível."
                    />
                  </li>
                );
              })}
            </ul>
          )}

          {documents.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Nenhum PDF livre. Anexe o PDF assinado na locação ou no cliente
              primeiro — só PDFs sem pedido em andamento aparecem aqui.
            </p>
          ) : null}

          {state.error ? (
            <p className="text-sm text-destructive">{state.error}</p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
              disabled={pending}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={pending || chosenCount === 0}>
              {pending
                ? "Vinculando…"
                : chosenCount > 1
                  ? `Vincular ${chosenCount} documentos`
                  : "Vincular"}
            </Button>
          </DialogFooter>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
