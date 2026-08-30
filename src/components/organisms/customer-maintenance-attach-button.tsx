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
import { FormField } from "@/components/molecules/form-field";
import { SelectField } from "@/components/molecules/select-field";
import { Input } from "@/components/atoms/input";
import { FILE_ACCEPT } from "@/core/documents/document.entity";
import { attachMaintenanceDocumentAction } from "@/app/area-cliente/actions";
import type { ActionState } from "@/lib/action-result";

/**
 * Attach a document to a maintenance the customer registered — they choose the
 * type (recibo, nota, orçamento, foto…). Lets them fix a rejected refund (e.g.
 * add the missing receipt) and request it again.
 */
export function CustomerMaintenanceAttachButton({
  rentalId,
  maintenanceId,
  categories,
}: {
  rentalId: string;
  maintenanceId: string;
  categories: { id: string; name: string }[];
}) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const [state, dispatch, pending] = useActionState<ActionState, FormData>(
    attachMaintenanceDocumentAction,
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
          Anexar
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Anexar documento</DialogTitle>
          <DialogDescription>
            Envie um documento desta manutenção e escolha o tipo.
          </DialogDescription>
        </DialogHeader>
        <ActionForm action={dispatch} className="space-y-3">
          <input type="hidden" name="rentalId" value={rentalId} />
          <input type="hidden" name="maintenanceId" value={maintenanceId} />
          <SelectField
            label="Tipo"
            name="categoryId"
            defaultValue={categories[0]?.id}
            options={categories.map((c) => ({ value: c.id, label: c.name }))}
          />
          <FormField label="Arquivo(s)">
            <Input type="file" name="files" multiple accept={FILE_ACCEPT} required />
          </FormField>
          {state.error ? (
            <p className="text-sm text-destructive">{state.error}</p>
          ) : null}
          <div className="flex justify-end">
            <Button type="submit" disabled={pending}>
              {pending ? "Enviando…" : "Anexar"}
            </Button>
          </div>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
