"use client";

import { useActionState, useEffect, useRef } from "react";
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
import { ConfirmActionButton } from "@/components/molecules/confirm-action-button";
import { InputField } from "@/components/molecules/input-field";
import {
  addWaivedDayAction,
  removeWaivedDayAction,
} from "@/app/gestao/locacoes/actions";
import {
  waivedReasonVisible,
  type WaivedDay,
} from "@/core/rentals/rental.entity";
import { formatCalendarDate } from "@/lib/format";
import type { ActionState } from "@/lib/action-result";

/**
 * Dias ESPECÍFICOS abonados na diária (ex.: descontados por uma manutenção que
 * o locatário pagou): não são cobrados pela automação nem contam no saldo.
 */
export function WaivedDaysDialog({
  rentalId,
  days,
}: {
  rentalId: string;
  days: WaivedDay[];
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    addWaivedDayAction,
    {},
  );
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.ok) {
      formRef.current?.reset();
      router.refresh();
    }
  }, [state, router]);

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          Dias abonados{days.length ? ` (${days.length})` : ""}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Dias abonados</DialogTitle>
          <DialogDescription>
            Dias em que a diária não é cobrada — por exemplo, descontados por
            uma manutenção que o locatário pagou. A cobrança automática pula
            esses dias e eles não contam no que deveria ter sido cobrado.
          </DialogDescription>
        </DialogHeader>
        {days.length ? (
          <ul className="divide-y divide-border rounded-md border">
            {days.map((d) => (
              <li key={d.date} className="flex items-center gap-3 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">
                    {formatCalendarDate(d.date)}
                  </p>
                  {d.reason ? (
                    <p className="text-xs text-muted-foreground">
                      {d.reason}
                      {waivedReasonVisible(d) ? " · aparece no relatório" : ""}
                    </p>
                  ) : null}
                </div>
                <ConfirmActionButton
                  action={removeWaivedDayAction}
                  hidden={{ rentalId, date: d.date }}
                  title="Desfazer abono?"
                  description="O dia volta a contar como diária devida."
                  confirmLabel="Desfazer abono"
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Nenhum dia abonado.</p>
        )}
        <ActionForm ref={formRef} action={formAction} className="space-y-3">
          <input type="hidden" name="rentalId" value={rentalId} />
          <InputField label="Dia" name="date" type="date" required />
          <InputField
            label="Motivo"
            name="reason"
            placeholder="Ex.: manutenção paga pelo locatário"
          />
          <label className="flex items-center gap-2 text-sm">
            <Checkbox name="showInReport" />
            Mostrar o motivo no relatório do cliente
          </label>
          {state.error ? (
            <p className="text-sm text-destructive">{state.error}</p>
          ) : null}
          <div className="flex justify-end">
            <Button type="submit" disabled={pending}>
              {pending ? "Abonando…" : "Abonar dia"}
            </Button>
          </div>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
