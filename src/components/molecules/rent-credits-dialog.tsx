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
import { MoneyField } from "@/components/molecules/money-field";
import {
  addRentCreditAction,
  removeRentCreditAction,
} from "@/app/gestao/locacoes/actions";
import type { RentCredit } from "@/core/rentals/rental.entity";
import { formatCalendarDate, formatCurrency } from "@/lib/format";
import type { ActionState } from "@/lib/action-result";

/**
 * Descontos em dinheiro no aluguel — ex.: o locatário pagou uma manutenção de
 * R$ 50 do bolso e a casa abateu da semana. Contam como pagamento: abatem o
 * aluguel em aberto mais antigo. Vale em qualquer periodicidade (o abono, que
 * tira o dia inteiro, é só da diária).
 */
export function RentCreditsDialog({
  rentalId,
  credits,
}: {
  rentalId: string;
  credits: RentCredit[];
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    addRentCreditAction,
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
          Descontos{credits.length ? ` (${credits.length})` : ""}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Descontos no aluguel</DialogTitle>
          <DialogDescription>
            Valor abatido do aluguel — por exemplo, uma manutenção que o
            locatário pagou do bolso. Conta como pagamento.
          </DialogDescription>
        </DialogHeader>
        {credits.length ? (
          <ul className="divide-y divide-border rounded-md border">
            {credits.map((c) => (
              <li key={c.id} className="flex items-center gap-3 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">
                    {formatCurrency(c.amount)} · {formatCalendarDate(c.date)}
                  </p>
                  {c.reason ? (
                    <p className="text-xs text-muted-foreground">
                      {c.reason}
                      {c.showInReport ? " · aparece no relatório" : ""}
                    </p>
                  ) : null}
                </div>
                <ConfirmActionButton
                  action={removeRentCreditAction}
                  hidden={{ rentalId, creditId: c.id }}
                  title="Desfazer desconto?"
                  description="O valor volta a faltar no aluguel."
                  confirmLabel="Desfazer"
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Nenhum desconto.</p>
        )}
        <ActionForm ref={formRef} action={formAction} className="space-y-3">
          <input type="hidden" name="rentalId" value={rentalId} />
          <div className="grid grid-cols-2 gap-3">
            <InputField label="Dia" name="date" type="date" required />
            <MoneyField label="Valor (R$)" name="amount" required />
          </div>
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
              {pending ? "Salvando…" : "Dar desconto"}
            </Button>
          </div>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
