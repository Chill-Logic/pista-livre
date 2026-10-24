"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import { Checkbox } from "@/components/atoms/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/atoms/dialog";
import { setBillingSkipWeekdaysAction } from "@/app/gestao/locacoes/actions";
import { WEEKDAY_LABELS, weekdayListLabel } from "@/lib/labels";
import type { ActionState } from "@/lib/action-result";

/**
 * Dias da semana em que a DIÁRIA não cobra (ex.: domingo). A automação pula
 * esses dias: a série anda direto para o próximo dia que cobra.
 */
export function BillingSkipDaysDialog({
  rentalId,
  skipWeekdays,
}: {
  rentalId: string;
  skipWeekdays: number[];
}) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    setBillingSkipWeekdaysAction,
    {},
  );
  const router = useRouter();

  useEffect(() => {
    if (state.ok) {
      setOpen(false);
      router.refresh();
    }
  }, [state.ok, router]);

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <span>
        {skipWeekdays.length === 0
          ? "Cobra todos os dias"
          : `Não cobra: ${weekdayListLabel(skipWeekdays)}`}
      </span>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button variant="link" size="sm" className="h-auto p-0 text-xs">
            Alterar
          </Button>
        </DialogTrigger>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Dias sem cobrança</DialogTitle>
            <DialogDescription>
              Nos dias marcados a diária não é cobrada: a cobrança automática
              pula direto para o próximo dia.
            </DialogDescription>
          </DialogHeader>
          <ActionForm action={formAction} className="space-y-4">
            <input type="hidden" name="rentalId" value={rentalId} />
            <div className="grid grid-cols-2 gap-2">
              {WEEKDAY_LABELS.map((label, day) => (
                <label key={day} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    name="skipWeekday"
                    value={String(day)}
                    defaultChecked={skipWeekdays.includes(day)}
                  />
                  {label}
                </label>
              ))}
            </div>
            {state.error ? (
              <p className="text-sm text-destructive">{state.error}</p>
            ) : null}
            <div className="flex justify-end">
              <Button type="submit" disabled={pending}>
                {pending ? "Salvando…" : "Salvar"}
              </Button>
            </div>
          </ActionForm>
        </DialogContent>
      </Dialog>
    </div>
  );
}
