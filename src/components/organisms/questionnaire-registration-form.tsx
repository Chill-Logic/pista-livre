"use client";

import { useActionState, useEffect, useState } from "react";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import { Input } from "@/components/atoms/input";
import { FormField } from "@/components/molecules/form-field";
import { InputField } from "@/components/molecules/input-field";
import { SelectField } from "@/components/molecules/select-field";
import {
  DEFAULT_NATIONALITY,
  MARITAL_STATUSES,
} from "@/core/customers/customer.entity";
import { maskCep, maskCpf, maskPhone, maskRg, onlyDigits } from "@/lib/masks";
import type { ActionState } from "@/lib/action-result";

/** O envio devolve o link do WhatsApp já com o briefing escrito. */
export interface RegistrationState extends ActionState {
  whatsappUrl?: string;
}

type Action = (
  state: RegistrationState,
  fd: FormData,
) => Promise<RegistrationState>;

interface ViaCepResponse {
  logradouro?: string;
  bairro?: string;
  localidade?: string;
  uf?: string;
  erro?: boolean;
}

/**
 * Etapa 3 — os dados que o contrato exige, preenchidos pelo próprio cliente.
 * Mesma validação do cadastro do staff (CPF com dígito, e-mail), com CEP
 * autopreenchendo o endereço. A CNH é enviada como arquivo; o número/validade
 * são opcionais e, quando vêm completos, já liberam a geração do contrato.
 */
export function QuestionnaireRegistrationForm({
  action,
  token,
  defaults,
}: {
  action: Action;
  token: string;
  defaults: { name: string; email: string; phone: string };
}) {
  const [state, dispatch, pending] = useActionState<RegistrationState, FormData>(
    action,
    {},
  );

  // Envio concluído: leva o cliente direto pra conversa com a mensagem pronta.
  // `assign` (navegação, não popup) porque bloqueador de pop-up mataria um
  // window.open disparado depois do await. Sem número configurado, a tela final
  // do questionário assume e só agradece.
  useEffect(() => {
    if (state.ok && state.whatsappUrl) {
      window.location.assign(state.whatsappUrl);
    }
  }, [state.ok, state.whatsappUrl]);

  const [cpf, setCpf] = useState("");
  const [rg, setRg] = useState("");
  const [phone, setPhone] = useState(maskPhone(defaults.phone));
  const [zip, setZip] = useState("");
  const [addressLine, setAddressLine] = useState("");
  const [neighborhood, setNeighborhood] = useState("");
  const [city, setCity] = useState("");
  const [uf, setUf] = useState("");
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
    <ActionForm action={dispatch} className="space-y-6">
      <input type="hidden" name="token" value={token} />

      <section className="space-y-4">
        <h2 className="text-sm font-semibold text-muted-foreground">
          Seus dados
        </h2>
        <InputField
          label="Nome completo"
          name="name"
          required
          defaultValue={defaults.name}
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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
            label="Data de nascimento"
            name="birthDate"
            type="date"
            required
          />
          <InputField
            label="RG"
            name="rg"
            placeholder="00.000.000-0"
            value={rg}
            onChange={(e) => setRg(maskRg(e.target.value))}
          />
          <InputField
            label="Nacionalidade"
            name="nationality"
            defaultValue={DEFAULT_NATIONALITY}
          />
          <SelectField
            label="Estado civil"
            name="maritalStatus"
            placeholder="Selecione"
            options={MARITAL_STATUSES.map((s) => ({ value: s, label: s }))}
          />
          <InputField label="Profissão" name="profession" />
          <InputField
            label="E-mail"
            name="email"
            type="email"
            required
            defaultValue={defaults.email}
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
          <InputField label="Número" name="addressNumber" />
          <InputField label="Complemento" name="complement" />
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
            label="Estado (UF)"
            name="state"
            maxLength={2}
            value={uf}
            onChange={(e) => setUf(e.target.value.toUpperCase())}
          />
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-sm font-semibold text-muted-foreground">CNH</h2>
        <FormField label="PDF ou foto da sua CNH digital — opcional">
          <Input
            type="file"
            name="cnhFile"
            accept="application/pdf,image/*"
            capture="environment"
          />
        </FormField>
        <p className="text-xs text-muted-foreground">
          Tudo nesta seção é opcional — preencher adianta a emissão do
          contrato.
        </p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <InputField label="Número da CNH" name="driverLicense" />
          <InputField
            label="Emissão"
            name="driverLicenseIssuedAt"
            type="date"
          />
          <InputField
            label="Validade"
            name="driverLicenseValidUntil"
            type="date"
          />
        </div>
      </section>

      {state.error ? (
        <p className="text-sm text-destructive">{state.error}</p>
      ) : null}

      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Enviando…" : "Enviar meus dados"}
      </Button>
    </ActionForm>
  );
}
