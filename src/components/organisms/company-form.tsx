"use client";

import { useActionState } from "react";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import { InputField } from "@/components/molecules/input-field";
import { formatCnpj } from "@/core/shared/cnpj";
import type { Company } from "@/core/companies/company.entity";
import type { ActionState } from "@/lib/action-result";

type Action = (state: ActionState, fd: FormData) => Promise<ActionState>;

export function CompanyForm({
  action,
  company,
}: {
  action: Action;
  company: Company;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    action,
    {},
  );

  return (
    <ActionForm action={formAction} className="space-y-4">
      <input type="hidden" name="companyId" value={company.id} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <InputField
          label="Razão social"
          name="legalName"
          required
          defaultValue={company.legalName}
        />
        <InputField
          label="Nome fantasia"
          name="tradeName"
          required
          defaultValue={company.tradeName}
        />
        <InputField
          label="CNPJ"
          name="document"
          required
          defaultValue={formatCnpj(company.document)}
          placeholder="00.000.000/0000-00 (aceita alfanumérico)"
        />
        <InputField
          label="Representante legal"
          name="representative"
          defaultValue={company.representative ?? ""}
        />
        <InputField
          label="E-mail"
          name="email"
          type="email"
          defaultValue={company.email ?? ""}
        />
        <InputField
          label="Telefone"
          name="phone"
          defaultValue={company.phone ?? ""}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <InputField
          label="Endereço"
          name="addressLine"
          defaultValue={company.addressLine ?? ""}
        />
        <InputField
          label="Número"
          name="addressNumber"
          defaultValue={company.addressNumber ?? ""}
        />
        <InputField
          label="Bairro"
          name="neighborhood"
          defaultValue={company.neighborhood ?? ""}
        />
        <InputField
          label="Complemento"
          name="complement"
          defaultValue={company.complement ?? ""}
        />
        <InputField
          label="Cidade"
          name="city"
          defaultValue={company.city ?? ""}
        />
        <InputField
          label="UF"
          name="state"
          maxLength={2}
          defaultValue={company.state ?? ""}
        />
        <InputField label="CEP" name="zip" defaultValue={company.zip ?? ""} />
      </div>

      {state.error ? (
        <p className="text-sm text-destructive">{state.error}</p>
      ) : null}
      {state.ok ? (
        <p className="text-sm text-success-foreground">Dados salvos.</p>
      ) : null}

      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando…" : "Salvar"}
        </Button>
      </div>
    </ActionForm>
  );
}
