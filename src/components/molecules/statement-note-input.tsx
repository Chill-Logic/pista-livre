"use client";

import { useRef, useState, useTransition } from "react";
import { AlertCircle, Check, Loader2, WandSparkles } from "lucide-react";
import { Input } from "@/components/atoms/input";
import { Button } from "@/components/atoms/button";
import type { ActionState } from "@/lib/action-result";

type Action = (state: ActionState, formData: FormData) => Promise<ActionState>;

/**
 * A célula de descrição NOSSA de um lançamento do extrato: edita no lugar e
 * grava sozinha ao sair do campo (ou no Enter). Editar linha a linha num modal
 * seria um clique por lançamento — aqui o operador desce a lista escrevendo.
 *
 * Quando o sistema reconhece a linha como um pix que nós emitimos, a sugestão
 * vira placeholder e um botão adota o texto com um clique.
 */
export function StatementNoteInput({
  action,
  source,
  transactionKey,
  date,
  amount,
  originalDescription,
  note,
  suggestion,
}: {
  action: Action;
  source: string;
  transactionKey: string;
  date: string | null;
  amount: number;
  originalDescription: string;
  note: string | null;
  suggestion: string | null;
}) {
  const [value, setValue] = useState(note ?? "");
  const saved = useRef(note ?? "");
  const [status, setStatus] = useState<"idle" | "saved" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const save = (next: string) => {
    const trimmed = next.trim();
    if (trimmed === saved.current) return;

    const formData = new FormData();
    formData.set("source", source);
    formData.set("transactionKey", transactionKey);
    formData.set("note", trimmed);
    if (date) formData.set("date", date);
    formData.set("amount", String(amount));
    formData.set("originalDescription", originalDescription);

    startTransition(async () => {
      const result = await action({}, formData);
      if (result.ok) {
        saved.current = trimmed;
        setStatus("saved");
        setError(null);
      } else {
        setStatus("error");
        setError(result.error ?? "Não foi possível salvar");
      }
    });
  };

  return (
    <div className="flex items-center gap-1.5">
      <Input
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setStatus("idle");
        }}
        onBlur={(e) => save(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            e.currentTarget.blur();
          }
          if (e.key === "Escape") {
            setValue(saved.current);
            setStatus("idle");
          }
        }}
        maxLength={500}
        placeholder={suggestion ? suggestion : "Adicionar descrição"}
        aria-label="Descrição do lançamento"
        className="h-8 text-sm"
      />

      {suggestion && !value ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-8 shrink-0 px-2 text-xs text-muted-foreground"
          title="Usar a descrição que o sistema já conhece"
          onClick={() => {
            setValue(suggestion);
            save(suggestion);
          }}
        >
          <WandSparkles className="h-3.5 w-3.5" />
        </Button>
      ) : null}

      <span className="w-4 shrink-0">
        {pending ? (
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
        ) : status === "saved" ? (
          <Check className="h-4 w-4 text-emerald-600" />
        ) : status === "error" ? (
          <AlertCircle className="h-4 w-4 text-destructive" aria-label={error ?? ""} />
        ) : null}
      </span>
    </div>
  );
}
