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
import { InputField } from "@/components/molecules/input-field";
import { SelectField } from "@/components/molecules/select-field";
import { MoneyField } from "@/components/molecules/money-field";
import { FormField } from "@/components/molecules/form-field";
import { Textarea } from "@/components/atoms/textarea";
import { PIX_KEY_TYPES } from "@/core/reimbursements/reimbursement.entity";
import { pixKeyTypeLabel } from "@/lib/labels";
import { requestReimbursementAction } from "@/app/area-cliente/actions";
import { formatCurrency } from "@/lib/format";
import type { ActionState } from "@/lib/action-result";

/**
 * Portal dialog for a customer to request a reimbursement (pix out). They set
 * the amount, the reason and where to receive it (pix key). Staff reviews it
 * later; the customer never touches charges — this is the only refund path.
 *
 * When tied to a maintenance (`maintenanceId` + `fixedAmount`), the amount is
 * LOCKED to the maintenance cost (no editing) — the receipt is the proof and the
 * customer can't inflate the refund.
 */
export function RequestReimbursementDialog({
  rentalId,
  defaultPixKey,
  maintenanceId,
  fixedAmount,
  defaultReason,
  triggerLabel = "Solicitar reembolso",
}: {
  rentalId: string;
  defaultPixKey: string;
  maintenanceId?: string;
  fixedAmount?: number;
  defaultReason?: string;
  triggerLabel?: string;
}) {
  const locked = fixedAmount != null;
  const [open, setOpen] = useState(false);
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

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          {triggerLabel}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{triggerLabel}</DialogTitle>
          <DialogDescription>
            Peça a devolução de um valor. A locadora vai analisar e, se aprovar,
            o pix é enviado para a chave informada.
          </DialogDescription>
        </DialogHeader>

        <ActionForm action={dispatch} className="space-y-4">
          <input type="hidden" name="rentalId" value={rentalId} />
          {maintenanceId ? (
            <input type="hidden" name="maintenanceId" value={maintenanceId} />
          ) : null}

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

          <FormField label="Motivo">
            <Textarea
              name="reason"
              rows={3}
              required
              defaultValue={defaultReason}
              placeholder="Explique por que está pedindo o reembolso"
            />
          </FormField>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <SelectField
              label="Tipo da chave pix"
              name="pixKeyType"
              defaultValue="CPF"
              options={PIX_KEY_TYPES.map((t) => ({
                value: t,
                label: pixKeyTypeLabel(t),
              }))}
            />
            <InputField
              label="Chave pix (destino)"
              name="pixKey"
              required
              defaultValue={defaultPixKey}
              placeholder="Onde deseja receber"
            />
          </div>

          {state.error ? (
            <p className="text-sm text-destructive">{state.error}</p>
          ) : null}

          <div className="flex justify-end">
            <Button type="submit" disabled={pending}>
              {pending ? "Enviando…" : "Enviar solicitação"}
            </Button>
          </div>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
