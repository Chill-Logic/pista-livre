"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/atoms/button";
import { Badge } from "@/components/atoms/badge";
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
import { InputField } from "@/components/molecules/input-field";
import { setAutoBillingAction } from "@/app/gestao/locacoes/actions";
import { rentSeriesHint } from "@/lib/labels";
import type { ActionState } from "@/lib/action-result";

/**
 * Enable/disable rent auto-billing. Enabling is confirmed in a modal that shows
 * the timing (prepaid/postpaid) and the exact next charge date, so staff can
 * verify it matches the deal before turning it on.
 */
export function AutoBillingToggle({
  rentalId,
  enabled,
  canEnable,
  timingLabel,
  ratePeriod,
  nextDueISO,
}: {
  rentalId: string;
  enabled: boolean;
  canEnable: boolean;
  timingLabel: string;
  ratePeriod: string;
  nextDueISO: string; // suggested first charge date (yyyy-mm-dd)
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    setAutoBillingAction,
    {},
  );
  const router = useRouter();

  useEffect(() => {
    if (state.ok) router.refresh();
  }, [state.ok, router]);

  if (enabled) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <Badge variant="success">Cobranças automáticas ativas</Badge>
        <form action={formAction}>
          <input type="hidden" name="rentalId" value={rentalId} />
          <input type="hidden" name="enabled" value="false" />
          <Button type="submit" variant="outline" size="sm" disabled={pending}>
            {pending ? "Desativando…" : "Desativar"}
          </Button>
        </form>
      </div>
    );
  }

  if (!canEnable) {
    return (
      <p className="text-sm text-muted-foreground">
        Ative a locação para habilitar as cobranças automáticas de aluguel.
      </p>
    );
  }

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          Habilitar cobranças automáticas
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Habilitar cobranças automáticas?</DialogTitle>
          <DialogDescription>
            O sistema vai gerar as cobranças de aluguel sozinho ({timingLabel}).
            Confirme a data da <strong>primeira cobrança</strong>: ela é criada
            agora e <strong>ancora toda a série</strong>.
          </DialogDescription>
        </DialogHeader>
        <form action={formAction} className="space-y-3">
          <input type="hidden" name="rentalId" value={rentalId} />
          <input type="hidden" name="enabled" value="true" />
          <InputField
            label="Data da primeira cobrança"
            name="firstDueDate"
            type="date"
            required
            defaultValue={nextDueISO}
          />
          <p className="text-xs text-muted-foreground">
            {rentSeriesHint(ratePeriod)}
          </p>
          {state.error ? (
            <p className="text-sm text-destructive">{state.error}</p>
          ) : null}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Cancelar
              </Button>
            </DialogClose>
            <Button type="submit" disabled={pending}>
              {pending ? "Habilitando…" : "Habilitar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
