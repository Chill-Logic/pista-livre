"use client";

import { useActionState, useEffect, useState } from "react";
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

/**
 * Vincula um envelope do provedor a um PDF nosso. O status e os signatários não
 * são escolhidos aqui — o servidor relê tudo do provedor. A tela só define o
 * par (envelope, documento).
 */
export function LinkEnvelopeDialog({
  externalId,
  envelopeName,
  envelopeStatus,
  documents,
}: {
  externalId: string;
  envelopeName: string;
  envelopeStatus: string;
  documents: LinkableDocument[];
}) {
  const [open, setOpen] = useState(false);
  const [documentId, setDocumentId] = useState("");
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    importEnvelopeAction,
    {},
  );

  useEffect(() => {
    if (state.ok) setOpen(false);
  }, [state.ok]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          Vincular
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Vincular envelope</DialogTitle>
          <DialogDescription>
            Escolha o PDF daqui que corresponde a{" "}
            <strong className="font-medium">{envelopeName}</strong> ({envelopeStatus}).
            O status e os signatários vêm do Clicksign — nada é reenviado.
          </DialogDescription>
        </DialogHeader>

        <ActionForm action={formAction} className="space-y-4">
          <input type="hidden" name="externalId" value={externalId} />

          <div className="space-y-1">
            <label htmlFor={`doc-${externalId}`} className="text-sm font-medium">
              PDF correspondente
            </label>
            <SearchCombobox
              id={`doc-${externalId}`}
              name="documentId"
              options={documents as SearchOption[]}
              value={documentId}
              onChange={setDocumentId}
              placeholder="Escolha o PDF…"
              searchPlaceholder="Buscar por nome do arquivo ou dono…"
              emptyLabel="Nenhum PDF encontrado."
            />
            {documents.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Nenhum PDF livre. Anexe o PDF assinado na locação ou no cliente
                primeiro — só PDFs sem pedido em andamento aparecem aqui.
              </p>
            ) : null}
          </div>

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
            <Button type="submit" disabled={pending || !documentId}>
              {pending ? "Vinculando…" : "Vincular"}
            </Button>
          </DialogFooter>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
