"use client";

import { useActionState } from "react";
import { Button } from "@/components/atoms/button";
import { Badge } from "@/components/atoms/badge";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import type { AsaasCustomerRef } from "@/core/ports/payment-read.port";
import { importAsaasCustomerAction } from "@/app/gestao/clientes/actions";
import type { ActionState } from "@/lib/action-result";

type Action = (state: ActionState, fd: FormData) => Promise<ActionState>;

function ImportButton({
  customer,
  action,
}: {
  customer: AsaasCustomerRef;
  action: Action;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    action,
    {},
  );

  return (
    <form action={formAction} className="flex items-center gap-2">
      <input type="hidden" name="asaasCustomerId" value={customer.id} />
      <input type="hidden" name="name" value={customer.name} />
      <input type="hidden" name="document" value={customer.document} />
      <input type="hidden" name="email" value={customer.email ?? ""} />
      <input type="hidden" name="phone" value={customer.phone ?? ""} />
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? "Importando…" : "Importar"}
      </Button>
      {state.error ? (
        <span className="text-xs text-destructive">{state.error}</span>
      ) : null}
    </form>
  );
}

/**
 * Customers that exist only in Asaas (no local counterpart by CPF). Importing
 * creates a local stub, already linked, that can be completed later by editing.
 */
export function AsaasOnlyCustomers({
  customers,
}: {
  customers: AsaasCustomerRef[];
}) {
  if (customers.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          Somente no Asaas
          <Badge variant="warning">{customers.length}</Badge>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <p className="mb-3 text-sm text-muted-foreground">
          Estes clientes existem no Asaas e ainda não estão na sua base. Importe
          para criar o cadastro local (você completa os dados depois).
        </p>
        <ul className="divide-y divide-border rounded-lg border">
          {customers.map((c) => (
            <li key={c.id} className="flex items-center gap-3 p-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{c.name}</p>
                <p className="text-xs text-muted-foreground">
                  {c.document || "sem CPF"}
                  {c.email ? ` · ${c.email}` : ""}
                </p>
              </div>
              <ImportButton customer={c} action={importAsaasCustomerAction} />
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
