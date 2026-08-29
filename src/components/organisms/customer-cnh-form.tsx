"use client";

import { useActionState } from "react";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import { InputField } from "@/components/molecules/input-field";
import { saveCustomerCnhAction } from "@/app/gestao/clientes/actions";
import type { ActionState } from "@/lib/action-result";

/** Capture/update a customer's CNH from the customer detail (inline). */
export function CustomerCnhForm({
  customerId,
  defaultNumber,
  defaultIssued,
  defaultValid,
}: {
  customerId: string;
  defaultNumber: string;
  defaultIssued: string;
  defaultValid: string;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    saveCustomerCnhAction,
    {},
  );

  return (
    <ActionForm action={formAction} className="space-y-4">
      <input type="hidden" name="customerId" value={customerId} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <InputField
          label="Número da CNH"
          name="driverLicense"
          required
          defaultValue={defaultNumber}
        />
        <InputField
          label="Emissão"
          name="driverLicenseIssuedAt"
          type="date"
          required
          defaultValue={defaultIssued}
        />
        <InputField
          label="Validade"
          name="driverLicenseValidUntil"
          type="date"
          required
          defaultValue={defaultValid}
        />
      </div>

      {state.error ? (
        <p className="text-sm text-destructive">{state.error}</p>
      ) : null}
      {state.ok ? (
        <p className="text-sm text-success-foreground">CNH salva.</p>
      ) : null}

      <div className="flex justify-end">
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? "Salvando…" : "Salvar CNH"}
        </Button>
      </div>
    </ActionForm>
  );
}
