"use client";

import { useActionState, useState } from "react";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import { InputField } from "@/components/molecules/input-field";
import { SelectField } from "@/components/molecules/select-field";
import { CopyCustomerDataRequestButton } from "@/components/molecules/copy-customer-data-request-button";
import { maskCep, maskCpf, maskPhone, maskRg, onlyDigits } from "@/lib/masks";
import type { ActionState } from "@/lib/action-result";
import {
  MARITAL_STATUSES,
  type Customer,
} from "@/core/customers/customer.entity";

/** Date → yyyy-mm-dd for `<input type="date">` (UTC: it is a calendar date). */
function dateInput(date: Date | null): string {
  return date ? new Date(date).toISOString().slice(0, 10) : "";
}

interface ViaCepResponse {
  logradouro?: string;
  bairro?: string;
  localidade?: string;
  uf?: string;
  erro?: boolean;
}

/**
 * Single form for creating and editing a customer. CNH data is captured later
 * (contract flow), so it is not part of this form.
 */
export function CustomerForm({
  action,
  customer,
  defaults,
  submitLabel = "Salvar",
}: {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  customer?: Customer;
  /** Pré-preenchimento no modo criação (ex.: conversão de lead). Ignorado em edição. */
  defaults?: { name?: string; email?: string; phone?: string; leadId?: string };
  submitLabel?: string;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    action,
    {},
  );

  // Masked / CEP-autofilled fields are controlled.
  const [cpf, setCpf] = useState(maskCpf(customer?.document ?? ""));
  const [rg, setRg] = useState(maskRg(customer?.rg ?? ""));
  const [emergencyPhone, setEmergencyPhone] = useState(
    maskPhone(customer?.emergencyContactPhone ?? ""),
  );
  const [phone, setPhone] = useState(
    maskPhone(customer?.phone ?? defaults?.phone ?? ""),
  );
  const [zip, setZip] = useState(maskCep(customer?.zip ?? ""));
  const [addressLine, setAddressLine] = useState(customer?.addressLine ?? "");
  const [neighborhood, setNeighborhood] = useState(
    customer?.neighborhood ?? "",
  );
  const [city, setCity] = useState(customer?.city ?? "");
  const [uf, setUf] = useState(customer?.state ?? "");
  const [cepLoading, setCepLoading] = useState(false);
  const [cepError, setCepError] = useState<string | null>(null);

  async function lookupCep(value: string) {
    const digits = onlyDigits(value);
    if (digits.length !== 8) return;
    setCepLoading(true);
    setCepError(null);
    try {
      const res = await fetch(`https://viacep.com.br/ws/${digits}/json/`);
      const data = (await res.json()) as ViaCepResponse;
      if (data.erro) {
        setCepError("CEP não encontrado");
        return;
      }
      if (data.logradouro) setAddressLine(data.logradouro);
      if (data.bairro) setNeighborhood(data.bairro);
      if (data.localidade) setCity(data.localidade);
      if (data.uf) setUf(data.uf);
    } catch {
      setCepError("Não foi possível buscar o CEP");
    } finally {
      setCepLoading(false);
    }
  }

  function onZipChange(value: string) {
    const masked = maskCep(value);
    setZip(masked);
    if (onlyDigits(masked).length === 8) void lookupCep(masked);
  }

  return (
    <ActionForm action={formAction} className="space-y-8">
      {customer ? (
        <input type="hidden" name="customerId" value={customer.id} />
      ) : null}
      {!customer && defaults?.leadId ? (
        <input type="hidden" name="leadId" value={defaults.leadId} />
      ) : null}

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-muted-foreground">
            Dados pessoais
          </h2>
          <CopyCustomerDataRequestButton />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <InputField
            label="Nome"
            name="name"
            required
            defaultValue={customer?.name ?? defaults?.name}
          />
          <InputField
            label="CPF"
            name="document"
            required
            inputMode="numeric"
            placeholder="000.000.000-00"
            value={cpf}
            onChange={(e) => setCpf(maskCpf(e.target.value))}
          />
          <InputField
            label="E-mail"
            name="email"
            type="email"
            required
            defaultValue={customer?.email ?? defaults?.email}
          />
          <InputField
            label="Telefone"
            name="phone"
            required
            inputMode="numeric"
            placeholder="(00) 00000-0000"
            value={phone}
            onChange={(e) => setPhone(maskPhone(e.target.value))}
          />
          <SelectField
            label="Estado civil"
            name="maritalStatus"
            placeholder="Selecione"
            defaultValue={customer?.maritalStatus ?? undefined}
            options={MARITAL_STATUSES.map((s) => ({ value: s, label: s }))}
          />
          <InputField
            label="Profissão"
            name="profession"
            defaultValue={customer?.profession ?? ""}
          />
          <InputField
            label="Data de nascimento"
            name="birthDate"
            type="date"
            defaultValue={dateInput(customer?.birthDate ?? null)}
          />
          <InputField
            label="RG"
            name="rg"
            placeholder="00.000.000-0"
            value={rg}
            onChange={(e) => setRg(maskRg(e.target.value))}
          />
        </div>
      </section>

      <section className="space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-muted-foreground">
            Contato de emergência / secundário
          </h2>
          <p className="text-xs text-muted-foreground">
            Segunda pessoa para falar com o cliente. O e-mail recebe cópia das
            cobranças do Asaas, e o contato pode ser escolhido como signatário.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <InputField
            label="Nome — opcional"
            name="emergencyContactName"
            defaultValue={customer?.emergencyContactName ?? ""}
          />
          <InputField
            label="Vínculo — opcional"
            name="emergencyContactRelation"
            placeholder="Ex.: mãe, cônjuge, amigo"
            defaultValue={customer?.emergencyContactRelation ?? ""}
          />
          <InputField
            label="Telefone — opcional"
            name="emergencyContactPhone"
            inputMode="numeric"
            placeholder="(00) 00000-0000"
            value={emergencyPhone}
            onChange={(e) => setEmergencyPhone(maskPhone(e.target.value))}
          />
          <InputField
            label="E-mail — opcional"
            name="emergencyContactEmail"
            type="email"
            defaultValue={customer?.emergencyContactEmail ?? ""}
          />
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-sm font-semibold text-muted-foreground">Endereço</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <InputField
            label={cepLoading ? "CEP (buscando…)" : "CEP"}
            name="zip"
            inputMode="numeric"
            placeholder="00000-000"
            value={zip}
            onChange={(e) => onZipChange(e.target.value)}
            error={cepError ?? undefined}
          />
          <InputField
            label="Logradouro"
            name="addressLine"
            value={addressLine}
            onChange={(e) => setAddressLine(e.target.value)}
          />
          <InputField
            label="Número"
            name="addressNumber"
            defaultValue={customer?.addressNumber ?? ""}
          />
          <InputField
            label="Complemento"
            name="complement"
            defaultValue={customer?.complement ?? ""}
          />
          <InputField
            label="Bairro"
            name="neighborhood"
            value={neighborhood}
            onChange={(e) => setNeighborhood(e.target.value)}
          />
          <InputField
            label="Cidade"
            name="city"
            value={city}
            onChange={(e) => setCity(e.target.value)}
          />
          <InputField
            label="UF"
            name="state"
            value={uf}
            onChange={(e) => setUf(e.target.value.toUpperCase().slice(0, 2))}
          />
        </div>
      </section>

      {state.error ? (
        <p className="text-sm text-destructive">{state.error}</p>
      ) : null}

      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando…" : submitLabel}
        </Button>
      </div>
    </ActionForm>
  );
}
