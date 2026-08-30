"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Star, Trash2 } from "lucide-react";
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
import type { WalletMethod } from "@/core/wallet/wallet-method.entity";
import type { ActionState } from "@/lib/action-result";

type Action = (state: ActionState, fd: FormData) => Promise<ActionState>;

/**
 * Manage a customer's wallet of pix methods — used both in the portal (customer
 * self-service) and in gestão (staff, handy for backfill). The pix key is
 * validated (DICT) on add, so each row shows the confirmed owner.
 */
export function WalletMethodsManager({
  methods,
  customerId,
  addAction,
  setDefaultAction,
  removeAction,
}: {
  methods: WalletMethod[];
  /** Provided when staff manages someone else's wallet; omitted in the portal. */
  customerId?: string;
  addAction: Action;
  setDefaultAction: Action;
  removeAction: Action;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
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

  useEffect(() => {
    if (addState.ok) {
      setOpen(false);
      router.refresh();
    }
  }, [addState.ok, router]);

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
                  {m.ownerName ?? "—"}
                  {m.isDefault ? (
                    <Badge variant="success" className="ml-2">
                      Padrão
                    </Badge>
                  ) : null}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {m.pixKeyType ? pixKeyTypeLabel(m.pixKeyType) : "PIX"} ·{" "}
                  {m.pixKey}
                  {m.bank ? ` · ${m.bank}` : ""}
                  {m.ownerDocument ? ` · ${m.ownerDocument}` : ""}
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
                    title="Definir como padrão"
                  >
                    <Star className="mr-1 h-4 w-4" /> Padrão
                  </Button>
                </form>
              ) : null}
              <form
                action={removeDispatch}
                onSubmit={() => router.refresh()}
              >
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

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button variant="outline" size="sm">
            Adicionar chave pix
          </Button>
        </DialogTrigger>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Adicionar chave pix</DialogTitle>
          </DialogHeader>
          <ActionForm action={addDispatch} className="space-y-3">
            {customerId ? (
              <input type="hidden" name="customerId" value={customerId} />
            ) : null}
            <SelectField
              label="Tipo da chave"
              name="pixKeyType"
              defaultValue="CPF"
              options={PIX_KEY_TYPES.map((t) => ({
                value: t,
                label: pixKeyTypeLabel(t),
              }))}
            />
            <InputField label="Chave pix" name="pixKey" required />
            <InputField label="Apelido (opcional)" name="label" />
            <p className="text-xs text-muted-foreground">
              A chave é validada no banco — confirmamos o titular antes de salvar.
            </p>
            {addState.error ? (
              <p className="text-sm text-destructive">{addState.error}</p>
            ) : null}
            <div className="flex justify-end">
              <Button type="submit" disabled={adding}>
                {adding ? "Validando…" : "Validar e salvar"}
              </Button>
            </div>
          </ActionForm>
        </DialogContent>
      </Dialog>
    </div>
  );
}
