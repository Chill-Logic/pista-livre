"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Star, Trash2 } from "lucide-react";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/atoms/dialog";
import { InputField } from "@/components/molecules/input-field";
import { SelectField } from "@/components/molecules/select-field";
import { Badge } from "@/components/atoms/badge";
import { PIX_KEY_TYPES } from "@/core/reimbursements/reimbursement.entity";
import { pixKeyTypeLabel } from "@/lib/labels";
import { maskCpf, maskPixKey } from "@/lib/masks";
import type { WalletMethod } from "@/core/wallet/wallet-method.entity";
import type { PixKeyPreview } from "@/lib/wallet-preview";
import type { ActionState } from "@/lib/action-result";

type Action = (state: ActionState, fd: FormData) => Promise<ActionState>;

/**
 * Manage a customer's pix wallet — used in the portal (self-service) and in
 * gestão (staff, handy for backfill). Adding is a dead-simple 2-step flow:
 * type the key → "Verificar chave" → confirm the owner Asaas returned → add.
 * No jargon, no nickname typing (the bank name is used as the label).
 */
export function WalletMethodsManager({
  methods,
  customerId,
  addAction,
  setDefaultAction,
  removeAction,
  previewAction,
  prefill,
}: {
  methods: WalletMethod[];
  customerId?: string;
  addAction: Action;
  setDefaultAction: Action;
  removeAction: Action;
  previewAction: (type: string, key: string) => Promise<PixKeyPreview>;
  /** Known customer values by key type (CPF/EMAIL/PHONE) to pre-fill the field. */
  prefill?: Record<string, string | undefined>;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pixKeyType, setPixKeyType] = useState("CPF");
  const [pixKey, setPixKey] = useState(maskCpf(prefill?.CPF ?? ""));
  const [preview, setPreview] = useState<PixKeyPreview | null>(null);
  const [verifying, startVerify] = useTransition();

  const [addState, addDispatch, adding] = useActionState<ActionState, FormData>(
    addAction,
    {},
  );
  const [, setDefaultDispatch] = useActionState<ActionState, FormData>(
    setDefaultAction,
    {},
  );
  const [, removeDispatch] = useActionState<ActionState, FormData>(
    removeAction,
    {},
  );

  const reset = () => {
    setPixKeyType("CPF");
    setPixKey(maskCpf(prefill?.CPF ?? ""));
    setPreview(null);
  };

  useEffect(() => {
    if (addState.ok) {
      setOpen(false);
      router.refresh();
    }
  }, [addState.ok, router]);

  const verify = () => {
    setPreview(null);
    startVerify(async () => {
      const result = await previewAction(pixKeyType, pixKey);
      setPreview(result);
    });
  };

  const confirmed = preview?.ok === true;

  return (
    <div className="space-y-3">
      {methods.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nenhuma chave pix cadastrada.
        </p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border">
          {methods.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-3 p-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">
                  {m.ownerName ?? m.pixKey}
                  {m.isDefault ? (
                    <Badge variant="success" className="ml-2">
                      Padrão
                    </Badge>
                  ) : null}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {m.bank ? `${m.bank} · ` : ""}
                  {m.pixKeyType ? pixKeyTypeLabel(m.pixKeyType) : "PIX"}:{" "}
                  {m.pixKey}
                </p>
              </div>
              {!m.isDefault ? (
                <form action={setDefaultDispatch}>
                  {customerId ? (
                    <input type="hidden" name="customerId" value={customerId} />
                  ) : null}
                  <input type="hidden" name="methodId" value={m.id} />
                  <Button
                    type="submit"
                    variant="ghost"
                    size="sm"
                    title="Usar como principal"
                  >
                    <Star className="mr-1 h-4 w-4" /> Principal
                  </Button>
                </form>
              ) : null}
              <form action={removeDispatch} onSubmit={() => router.refresh()}>
                {customerId ? (
                  <input type="hidden" name="customerId" value={customerId} />
                ) : null}
                <input type="hidden" name="methodId" value={m.id} />
                <Button
                  type="submit"
                  variant="ghost"
                  size="icon"
                  title="Remover"
                  className="text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </form>
            </li>
          ))}
        </ul>
      )}

      <Dialog
        open={open}
        onOpenChange={(v) => {
          setOpen(v);
          reset(); // fresh fields each time it opens/closes
        }}
      >
        <DialogTrigger asChild>
          <Button variant="outline" size="sm">
            + Adicionar chave pix
          </Button>
        </DialogTrigger>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Adicionar chave pix</DialogTitle>
          </DialogHeader>

          {/* Passo 1: digitar + verificar */}
          <div className="space-y-3">
            <SelectField
              label="Tipo de chave"
              value={pixKeyType}
              onValueChange={(v) => {
                setPixKeyType(v);
                // Pré-preenche com o dado do cliente (editável); some p/ tipos
                // sem valor conhecido (CNPJ/aleatória).
                setPixKey(maskPixKey(v, prefill?.[v] ?? ""));
                setPreview(null);
              }}
              options={PIX_KEY_TYPES.map((t) => ({
                value: t,
                label: pixKeyTypeLabel(t),
              }))}
            />
            <InputField
              label="Sua chave pix"
              value={pixKey}
              onChange={(e) => {
                setPixKey(maskPixKey(pixKeyType, e.target.value));
                setPreview(null);
              }}
              placeholder="Digite a chave"
            />

            {!confirmed ? (
              <Button
                type="button"
                className="w-full"
                onClick={verify}
                disabled={verifying || pixKey.trim().length === 0}
              >
                {verifying ? "Verificando…" : "Verificar chave"}
              </Button>
            ) : null}

            {preview && !preview.ok ? (
              <p className="text-sm text-destructive">{preview.error}</p>
            ) : null}
          </div>

          {/* Passo 2: confirmar o titular e adicionar */}
          {confirmed ? (
            <div className="mt-2 space-y-3">
              <div className="rounded-lg border bg-success/10 p-3">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <CheckCircle2 className="h-4 w-4 text-success-foreground" />
                  Encontramos essa conta:
                </div>
                <p className="mt-1 text-base font-bold">{preview!.ownerName}</p>
                <p className="text-xs text-muted-foreground">
                  {preview!.bank ?? "Banco"}
                  {preview!.ownerDocument ? ` · ${preview!.ownerDocument}` : ""}
                </p>
              </div>

              <ActionForm action={addDispatch} className="space-y-2">
                {customerId ? (
                  <input type="hidden" name="customerId" value={customerId} />
                ) : null}
                <input type="hidden" name="pixKeyType" value={pixKeyType} />
                <input type="hidden" name="pixKey" value={pixKey} />
                <input type="hidden" name="label" value={preview!.bank ?? ""} />
                {addState.error ? (
                  <p className="text-sm text-destructive">{addState.error}</p>
                ) : null}
                <Button type="submit" className="w-full" disabled={adding}>
                  {adding ? "Adicionando…" : "Sim, adicionar essa chave"}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  className="w-full"
                  onClick={() => setPreview(null)}
                >
                  Não, corrigir
                </Button>
              </ActionForm>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
