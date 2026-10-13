"use client";

import { useState, useTransition } from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import { Checkbox } from "@/components/atoms/checkbox";
import type { ActionState } from "@/lib/action-result";

type Action = (state: ActionState, formData: FormData) => Promise<ActionState>;

/**
 * Marca o lançamento como transferência entre as NOSSAS contas (Asaas ↔ Inter).
 * Um pix de uma conta para a outra aparece como saída num extrato e entrada no
 * outro: contado nos dois, infla faturamento e gasto no mesmo valor. Marcado, o
 * lançamento sai dos totais do período e é reportado à parte — a linha, porém,
 * continua no extrato, porque ela é a prova do banco e o saldo tem que fechar.
 *
 * Salva na hora (otimista): o total do rodapé é recalculado no servidor, então
 * a marca precisa ir e voltar; em caso de erro o checkbox volta ao que era.
 */
export function StatementInternalToggle({
  action,
  source,
  transactionKey,
  date,
  amount,
  originalDescription,
  internal,
  suggested,
}: {
  action: Action;
  source: string;
  transactionKey: string;
  date: string | null;
  amount: number;
  originalDescription: string;
  internal: boolean;
  suggested: boolean;
}) {
  const [checked, setChecked] = useState(internal);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const toggle = (next: boolean) => {
    const previous = checked;
    setChecked(next);
    setError(null);

    const formData = new FormData();
    formData.set("source", source);
    formData.set("transactionKey", transactionKey);
    formData.set("internal", next ? "1" : "0");
    if (date) formData.set("date", date);
    formData.set("amount", String(amount));
    formData.set("originalDescription", originalDescription);

    startTransition(async () => {
      const result = await action({}, formData);
      if (!result.ok) {
        setChecked(previous);
        setError(result.error ?? "Não foi possível salvar");
      }
    });
  };

  return (
    <div className="flex items-center justify-center gap-1.5">
      <Checkbox
        checked={checked}
        disabled={pending}
        onChange={(e) => toggle(e.target.checked)}
        aria-label="Transferência entre as nossas contas"
        title={
          suggested && !checked
            ? "A contraparte parece ser a própria empresa — confira e marque se for transferência entre as nossas contas"
            : "Transferência entre as nossas contas (fica fora do faturamento e do gasto)"
        }
      />
      <span className="w-4 shrink-0">
        {pending ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
        ) : error ? (
          <AlertCircle className="h-3.5 w-3.5 text-destructive" aria-label={error} />
        ) : suggested && !checked ? (
          // Pista, nunca decisão: nada sai do total sem alguém marcar.
          <span className="text-[10px] text-muted-foreground" title="Parece ser a própria empresa">
            ?
          </span>
        ) : null}
      </span>
    </div>
  );
}
