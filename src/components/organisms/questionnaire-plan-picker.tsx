"use client";

import { useActionState, useState } from "react";
import { Check } from "lucide-react";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import { Badge } from "@/components/atoms/badge";
import { cn } from "@/lib/utils";
import type { ActionState } from "@/lib/action-result";

type Action = (state: ActionState, fd: FormData) => Promise<ActionState>;

/** Plano como o cliente lê — já formatado no servidor. */
export interface PlanCard {
  id: string;
  name: string;
  description: string | null;
  price: string;
  terms: string;
  highlights: string[];
  ownershipAtEnd: boolean;
}

/**
 * Etapa 2 — apresentação dos planos. Valores e condições vêm do cadastro de
 * planos (nada fixo no código), então mudar o preço na gestão muda o que o
 * cliente vê aqui.
 */
export function QuestionnairePlanPicker({
  action,
  token,
  plans,
}: {
  action: Action;
  token: string;
  plans: PlanCard[];
}) {
  const [state, dispatch, pending] = useActionState<ActionState, FormData>(
    action,
    {},
  );
  const [selected, setSelected] = useState<string>(plans[0]?.id ?? "");

  if (plans.length === 0) {
    return (
      <p className="rounded-lg border bg-card p-6 text-sm text-muted-foreground">
        Estamos atualizando nossos planos. Nossa equipe vai falar com você em
        breve pelo WhatsApp.
      </p>
    );
  }

  return (
    <ActionForm action={dispatch} className="space-y-4">
      <input type="hidden" name="token" value={token} />
      <input type="hidden" name="planId" value={selected} />

      <div className="space-y-3">
        {plans.map((plan) => {
          const active = selected === plan.id;
          return (
            <button
              key={plan.id}
              type="button"
              onClick={() => setSelected(plan.id)}
              aria-pressed={active}
              className={cn(
                "w-full rounded-lg border p-4 text-left transition-colors",
                active
                  ? "border-primary bg-primary/5 ring-1 ring-primary"
                  : "bg-card hover:bg-muted/50",
              )}
            >
              {/* O selo não quebra no meio: com pouca largura ele desce pra
                  linha de baixo inteiro, em vez de partir em duas. */}
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-[12rem] flex-1">
                  <p className="font-semibold">{plan.name}</p>
                  {plan.description ? (
                    <p className="mt-0.5 text-sm text-muted-foreground">
                      {plan.description}
                    </p>
                  ) : null}
                </div>
                {plan.ownershipAtEnd ? (
                  <Badge
                    variant="success"
                    className="shrink-0 whitespace-nowrap"
                  >
                    Ao final o veículo é seu
                  </Badge>
                ) : null}
              </div>

              <p className="mt-3 text-xl font-bold text-primary">{plan.price}</p>
              <p className="text-xs text-muted-foreground">{plan.terms}</p>

              {plan.highlights.length > 0 ? (
                <ul className="mt-3 space-y-1">
                  {plan.highlights.map((h) => (
                    <li key={h} className="flex items-start gap-2 text-sm">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                      <span>{h}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </button>
          );
        })}
      </div>

      {state.error ? (
        <p className="text-sm text-destructive">{state.error}</p>
      ) : null}

      <Button type="submit" className="w-full" disabled={pending || !selected}>
        {pending ? "Enviando…" : "Quero este plano"}
      </Button>
    </ActionForm>
  );
}
