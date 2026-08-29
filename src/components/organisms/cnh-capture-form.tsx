"use client";

import { useActionState } from "react";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import { InputField } from "@/components/molecules/input-field";
import { saveCnhAction } from "@/app/gestao/contracts-actions";
import type { ActionState } from "@/lib/action-result";

/**
 * Captures the CNH before emitting a contract. Persists on the customer, then
 * continues to the contract preview.
 */
export function CnhCaptureForm({
  customerId,
  rentalId,
  templateId,
  defaultNumber,
  defaultIssued,
  defaultValid,
}: {
  customerId: string;
  rentalId: string;
  templateId: string;
  defaultNumber: string;
  defaultIssued: string;
  defaultValid: string;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    saveCnhAction,
    {},
  );

  return (
    <ActionForm action={formAction} className="space-y-4">
      <input type="hidden" name="customerId" value={customerId} />
      <input type="hidden" name="rentalId" value={rentalId} />
      <input type="hidden" name="templateId" value={templateId} />

      <p className="text-sm text-muted-foreground">
        Informe os dados da CNH do locatário para emitir o contrato. Eles ficam
        salvos no cadastro do cliente.
      </p>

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

      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando…" : "Salvar CNH e continuar"}
        </Button>
      </div>
    </ActionForm>
  );
}
