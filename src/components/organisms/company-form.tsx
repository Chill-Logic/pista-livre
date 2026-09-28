"use client";

import { useActionState, useState } from "react";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import { InputField } from "@/components/molecules/input-field";
import { maskCep, maskCnpj, maskPhone } from "@/lib/masks";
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

  // Campos mascarados são controlados (formatam enquanto digita).
  const [document, setDocument] = useState(maskCnpj(company.document));
  const [phone, setPhone] = useState(maskPhone(company.phone ?? ""));
  const [whatsapp, setWhatsapp] = useState(maskPhone(company.whatsapp ?? ""));
  const [zip, setZip] = useState(maskCep(company.zip ?? ""));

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
          value={document}
          onChange={(e) => setDocument(maskCnpj(e.target.value))}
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
          inputMode="tel"
          placeholder="(00) 0000-0000"
          value={phone}
          onChange={(e) => setPhone(maskPhone(e.target.value))}
        />
        <InputField
          label="WhatsApp de atendimento"
          name="whatsapp"
          inputMode="tel"
          placeholder="(21) 99999-9999"
          value={whatsapp}
          onChange={(e) => setWhatsapp(maskPhone(e.target.value))}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        O WhatsApp de atendimento é o número que recebe a mensagem do cliente ao
        concluir o questionário, com o resumo do que ele escolheu. Sem ele, o
        questionário apenas agradece e a equipe procura o cliente.
      </p>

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
        <InputField
          label="CEP"
          name="zip"
          inputMode="numeric"
          placeholder="00000-000"
          value={zip}
          onChange={(e) => setZip(maskCep(e.target.value))}
        />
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
