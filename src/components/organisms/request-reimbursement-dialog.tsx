"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/atoms/dialog";
import { SelectField } from "@/components/molecules/select-field";
import {
  rentalSelectOptions,
  type RentalOption,
} from "@/components/molecules/rental-status-badge";
import { MoneyField } from "@/components/molecules/money-field";
import { FormField } from "@/components/molecules/form-field";
import { Input } from "@/components/atoms/input";
import { Textarea } from "@/components/atoms/textarea";
import { FILE_ACCEPT } from "@/core/documents/document.entity";
import { requestReimbursementAction } from "@/app/area-cliente/actions";
import { formatCurrency } from "@/lib/format";
import { pixKeyTypeLabel } from "@/lib/labels";
import type { WalletMethod } from "@/core/wallet/wallet-method.entity";
import type { ActionState } from "@/lib/action-result";

/**
 * Portal dialog to request a reimbursement (pix out). The destination is a pix
 * key from the customer's wallet (already validated) — no key typing here. When
 * tied to a maintenance, the amount is LOCKED to the maintenance cost.
 *
 * A locação vem fixa (tela da locação) ou é escolhida na hora (home, onde o
 * cliente pode ter mais de uma). O servidor revalida dono e encerramento de
 * qualquer jeito — a escolha aqui é conveniência, não autorização.
 */
export function RequestReimbursementDialog({
  rentalId,
  rentals,
  walletMethods,
  maintenanceId,
  fixedAmount,
  defaultReason,
  triggerLabel = "Solicitar reembolso",
  triggerVariant = "outline",
}: {
  rentalId?: string;
  /** Locações elegíveis, quando não há uma fixa. Uma só é pré-selecionada. */
  rentals?: RentalOption[];
  walletMethods: WalletMethod[];
  maintenanceId?: string;
  fixedAmount?: number;
  defaultReason?: string;
  triggerLabel?: string;
  triggerVariant?: "default" | "outline";
}) {
  const locked = fixedAmount != null;
  const [open, setOpen] = useState(false);
  const [pickedRental, setPickedRental] = useState(
    rentalId ?? (rentals?.length === 1 ? rentals[0].id : ""),
  );
  const effectiveRentalId = rentalId ?? pickedRental;
  const defaultMethod =
    walletMethods.find((m) => m.isDefault) ?? walletMethods[0];
  const [methodId, setMethodId] = useState(defaultMethod?.id ?? "");
  const router = useRouter();
  const [state, dispatch, pending] = useActionState<ActionState, FormData>(
    requestReimbursementAction,
    {},
  );

  useEffect(() => {
    if (state.ok) {
      setOpen(false);
      router.refresh();
    }
  }, [state.ok, router]);

  const selected = walletMethods.find((m) => m.id === methodId);
  const hasMethods = walletMethods.length > 0;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant={triggerVariant}>
          {triggerLabel}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{triggerLabel}</DialogTitle>
          <DialogDescription>
            O pix é enviado para uma chave da sua carteira. A locadora analisa e,
            se aprovar, o valor é transferido.
          </DialogDescription>
        </DialogHeader>

        {!hasMethods ? (
          <div className="space-y-2 rounded-md border bg-muted/30 p-4 text-sm">
            <p>
              Você ainda não tem uma <strong>chave pix</strong> cadastrada. Vá em{" "}
              <strong>Minha carteira</strong> (na página inicial), cadastre e
              valide uma chave, depois volte aqui.
            </p>
          </div>
        ) : (
          <ActionForm action={dispatch} className="space-y-4">
            <input type="hidden" name="rentalId" value={effectiveRentalId} />

            {!rentalId && rentals && rentals.length > 1 ? (
              <SelectField
                label="Locação"
                value={pickedRental}
                onValueChange={setPickedRental}
                placeholder="Escolha a locação"
                options={rentalSelectOptions(rentals)}
              />
            ) : null}
            {maintenanceId ? (
              <input type="hidden" name="maintenanceId" value={maintenanceId} />
            ) : null}
            <input type="hidden" name="walletMethodId" value={methodId} />

            {locked ? (
              <>
                <input type="hidden" name="amount" value={fixedAmount} />
                <FormField label="Valor (fixo, referente à manutenção)">
                  <p className="rounded-md border bg-muted/30 p-3 text-sm font-semibold">
                    {formatCurrency(fixedAmount)}
                  </p>
                </FormField>
              </>
            ) : (
              <MoneyField label="Valor (R$)" name="amount" required />
            )}

            <SelectField
              label="Chave pix (destino)"
              value={methodId}
              onValueChange={setMethodId}
              options={walletMethods.map((m) => ({
                value: m.id,
                label: `${m.ownerName ?? "Chave"} · ${
                  m.pixKeyType ? pixKeyTypeLabel(m.pixKeyType) : "PIX"
                }`,
              }))}
            />
            {selected ? (
              <p className="rounded-md border bg-muted/30 p-2 text-xs text-muted-foreground">
                Vai para: <strong>{selected.ownerName}</strong>
                {selected.bank ? ` — ${selected.bank}` : ""} · {selected.pixKey}
              </p>
            ) : null}

            <FormField label="Motivo">
              <Textarea
                name="reason"
                rows={3}
                required
                defaultValue={defaultReason}
                placeholder="Explique por que está pedindo o reembolso"
              />
            </FormField>

            {/* Comprovante opcional: `image/*` no accept faz o celular oferecer
                a câmera junto da galeria/arquivos. */}
            <FormField label="Recibo / comprovante (opcional)">
              <Input type="file" name="files" multiple accept={FILE_ACCEPT} />
              <p className="mt-1 text-xs text-muted-foreground">
                Tire uma foto na hora ou escolha da galeria. Ajuda a locadora a
                aprovar mais rápido.
              </p>
            </FormField>

            {state.error ? (
              <p className="text-sm text-destructive">{state.error}</p>
            ) : null}

            <div className="flex justify-end">
              <Button
                type="submit"
                disabled={pending || !effectiveRentalId}
              >
                {pending ? "Enviando…" : "Enviar solicitação"}
              </Button>
            </div>
          </ActionForm>
        )}
      </DialogContent>
    </Dialog>
  );
}
