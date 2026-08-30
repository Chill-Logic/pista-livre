"use client";

import { AlertTriangle } from "lucide-react";
import { LinkAsaasButton } from "@/components/molecules/link-asaas-button";
import type { ReconcilableMatch } from "@/core/payments/billing.service";
import { linkAsaasCustomerAction } from "@/app/gestao/clientes/actions";

/**
 * Proactive heads-up: these local customers match an Asaas customer by CPF but
 * aren't linked yet. Staff can reconcile each with one click, right here.
 */
export function ReconcilableCustomersAlert({
  matches,
}: {
  matches: ReconcilableMatch[];
}) {
  if (matches.length === 0) return null;

  return (
    <div className="rounded-lg border border-warning/40 bg-warning/10 p-4">
      <div className="flex items-center gap-2 text-sm font-medium text-warning-foreground">
        <AlertTriangle className="h-4 w-4 text-warning" />
        {matches.length === 1
          ? "1 cliente pode ser conciliado com o Asaas"
          : `${matches.length} clientes podem ser conciliados com o Asaas`}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        Mesmo CPF nos dois lados, ainda sem vínculo. Vincule para casar os
        pagamentos ao cliente.
      </p>
      <ul className="mt-3 space-y-2">
        {matches.map((m) => (
          <li
            key={m.customerId}
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-card p-2.5"
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{m.customerName}</p>
              <p className="text-xs text-muted-foreground">{m.document}</p>
            </div>
            <LinkAsaasButton
              customerId={m.customerId}
              asaasCustomerId={m.asaasCustomerId}
              action={linkAsaasCustomerAction}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}
