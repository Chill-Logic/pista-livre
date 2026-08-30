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
import { MoneyField } from "@/components/molecules/money-field";
import { FormField } from "@/components/molecules/form-field";
import { Input } from "@/components/atoms/input";
import { Textarea } from "@/components/atoms/textarea";
import { FILE_ACCEPT } from "@/core/documents/document.entity";
import { createCustomerMaintenanceAction } from "@/app/area-cliente/actions";
import type { ActionState } from "@/lib/action-result";

/**
 * Portal form for a customer to register a maintenance they paid for on the
 * rented vehicle — cost + description + receipt. After saving, the row gets a
 * "Pedir reembolso" button (amount locked to this cost). The receipt is the
 * proof staff checks before approving the pix.
 */
export function CustomerMaintenanceForm({ rentalId }: { rentalId: string }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const today = new Date().toISOString().slice(0, 10);
  const [state, dispatch, pending] = useActionState<ActionState, FormData>(
    createCustomerMaintenanceAction,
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
        <Button size="sm">Registrar manutenção</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Registrar manutenção</DialogTitle>
          <DialogDescription>
            Registre um serviço que você pagou no veículo. Depois é só pedir o
            reembolso do valor na própria manutenção.
          </DialogDescription>
        </DialogHeader>

        <ActionForm action={dispatch} className="space-y-4">
          <input type="hidden" name="rentalId" value={rentalId} />

          <FormField label="O que foi feito">
            <Textarea
              name="description"
              rows={3}
              required
              placeholder="Ex.: troca de óleo e filtro na oficina X"
            />
          </FormField>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <MoneyField label="Valor pago (R$)" name="cost" required />
            <InputField
              label="Data"
              name="performedAt"
              type="date"
              defaultValue={today}
            />
          </div>

          <FormField label="Recibo / comprovante">
            <Input
              type="file"
              name="files"
              multiple
              accept={FILE_ACCEPT}
              required
            />
          </FormField>

          {state.error ? (
            <p className="text-sm text-destructive">{state.error}</p>
          ) : null}

          <div className="flex justify-end">
            <Button type="submit" disabled={pending}>
              {pending ? "Salvando…" : "Salvar manutenção"}
            </Button>
          </div>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
