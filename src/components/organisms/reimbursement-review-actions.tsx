"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ActionForm } from "@/components/molecules/action-form";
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
import { FormField } from "@/components/molecules/form-field";
import { InputField } from "@/components/molecules/input-field";
import { SelectField } from "@/components/molecules/select-field";
import { Textarea } from "@/components/atoms/textarea";
import {
  approveReimbursementAction,
  rejectReimbursementAction,
} from "@/app/gestao/reembolsos/actions";
import { PIX_KEY_TYPES } from "@/core/reimbursements/reimbursement.entity";
import { formatCurrency } from "@/lib/format";
import { pixKeyTypeLabel } from "@/lib/labels";
import type { ActionState } from "@/lib/action-result";

/**
 * Staff review of a PENDING reimbursement: approve (fires the pix transfer) or
 * reject with a note. Both confirm in a shadcn Dialog — approving moves money,
 * so it states the amount + destination before firing.
 */
export function ReimbursementReviewActions({
  id,
  amount,
  pixKey,
  pixKeyType,
}: {
  id: string;
  amount: number;
  pixKey: string;
  pixKeyType: string;
}) {
  const router = useRouter();
  const [approveOpen, setApproveOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);

  const [approveState, approveDispatch, approving] = useActionState<
    ActionState,
    FormData
  >(approveReimbursementAction, {});
  const [rejectState, rejectDispatch, rejecting] = useActionState<
    ActionState,
    FormData
  >(rejectReimbursementAction, {});

  useEffect(() => {
    if (approveState.ok) {
      setApproveOpen(false);
      router.refresh();
    }
  }, [approveState.ok, router]);
  useEffect(() => {
    if (rejectState.ok) {
      setRejectOpen(false);
      router.refresh();
    }
  }, [rejectState.ok, router]);

  return (
    <div className="flex items-center gap-2">
      {/* Recusar */}
      <Dialog open={rejectOpen} onOpenChange={setRejectOpen}>
        <DialogTrigger asChild>
          <Button variant="outline" size="sm">
            Recusar
          </Button>
        </DialogTrigger>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Recusar reembolso?</DialogTitle>
            <DialogDescription>
              Informe o motivo — o cliente verá esta mensagem.
            </DialogDescription>
          </DialogHeader>
          <ActionForm action={rejectDispatch} className="space-y-3">
            <input type="hidden" name="id" value={id} />
            <FormField label="Motivo da recusa">
              <Textarea name="note" rows={3} required />
            </FormField>
            {rejectState.error ? (
              <p className="text-sm text-destructive">{rejectState.error}</p>
            ) : null}
            <DialogFooter>
              <DialogClose asChild>
                <Button type="button" variant="outline">
                  Cancelar
                </Button>
              </DialogClose>
              <Button type="submit" variant="destructive" disabled={rejecting}>
                {rejecting ? "Recusando…" : "Recusar"}
              </Button>
            </DialogFooter>
          </ActionForm>
        </DialogContent>
      </Dialog>

      {/* Aprovar */}
      <Dialog open={approveOpen} onOpenChange={setApproveOpen}>
        <DialogTrigger asChild>
          <Button size="sm">Aprovar</Button>
        </DialogTrigger>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Aprovar reembolso?</DialogTitle>
            <DialogDescription>
              Um pix de <strong>{formatCurrency(amount)}</strong> será enviado
              para a chave abaixo. Confira ou corrija o destino antes de enviar —
              esta ação move dinheiro e não pode ser desfeita.
            </DialogDescription>
          </DialogHeader>
          <ActionForm action={approveDispatch} className="space-y-3">
            <input type="hidden" name="id" value={id} />
            <SelectField
              label="Tipo da chave pix"
              name="pixKeyType"
              defaultValue={pixKeyType}
              options={PIX_KEY_TYPES.map((t) => ({
                value: t,
                label: pixKeyTypeLabel(t),
              }))}
            />
            <InputField
              label="Chave pix (destino)"
              name="pixKey"
              defaultValue={pixKey}
              required
            />
            {approveState.error ? (
              <p className="text-sm text-destructive">{approveState.error}</p>
            ) : null}
            <DialogFooter>
              <DialogClose asChild>
                <Button type="button" variant="outline">
                  Cancelar
                </Button>
              </DialogClose>
              <Button type="submit" disabled={approving}>
                {approving ? "Enviando pix…" : "Aprovar e enviar"}
              </Button>
            </DialogFooter>
          </ActionForm>
        </DialogContent>
      </Dialog>
    </div>
  );
}
