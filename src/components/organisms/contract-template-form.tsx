"use client";

import { useActionState, useState } from "react";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import { Checkbox } from "@/components/atoms/checkbox";
import { InputField } from "@/components/molecules/input-field";
import { FormField } from "@/components/molecules/form-field";
import { RichTextEditor } from "@/components/molecules/rich-text-editor";
import type { ActionState } from "@/lib/action-result";
import type { ContractTemplate } from "@/core/contracts/contract.entity";

const VARIABLES = [
  "customer.name, .cpf, .rg, .nationality, .maritalStatus, .profession",
  "customer.cnh, .cnhIssuedAt, .cnhValidUntil, .address, .city, .state, .zip, .phone, .email",
  "vehicle.brandModel, .year, .color, .plate, .renavam, .chassis",
  "rental.startDate, .weeklyRate, .paymentDayName, .paymentMethod, .signaturePlaceDate",
  "caution.total, .weeklyInstallment, .weekday, .installments[], .lastDueDate",
  "company.legalName, .cnpj, .address, .zip, .representative",
];

export function ContractTemplateForm({
  action,
  template,
  submitLabel = "Salvar",
}: {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  template?: ContractTemplate;
  submitLabel?: string;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    action,
    {},
  );

  const [body, setBody] = useState(template?.bodyHtml ?? "");
  const [fixed, setFixed] = useState(template?.caucaoClauses.FIXED ?? "");
  const [weekly, setWeekly] = useState(template?.caucaoClauses.WEEKLY ?? "");
  const [installments, setInstallments] = useState(
    template?.caucaoClauses.INSTALLMENTS ?? "",
  );

  return (
    <ActionForm action={formAction} className="space-y-6">
      {template ? (
        <input type="hidden" name="templateId" value={template.id} />
      ) : null}
      <input type="hidden" name="bodyHtml" value={body} />
      <input type="hidden" name="caucao_FIXED" value={fixed} />
      <input type="hidden" name="caucao_WEEKLY" value={weekly} />
      <input type="hidden" name="caucao_INSTALLMENTS" value={installments} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <InputField
          label="Nome do modelo"
          name="name"
          required
          defaultValue={template?.name}
        />
        <label className="flex items-center gap-2 pt-6 text-sm">
          <Checkbox name="active" defaultChecked={template?.active ?? true} />
          Ativo (disponível para gerar contratos)
        </label>
      </div>

      <details className="rounded-md border bg-muted/30 p-3 text-xs text-muted-foreground">
        <summary className="cursor-pointer font-medium text-foreground">
          Variáveis disponíveis
        </summary>
        <ul className="mt-2 space-y-1">
          {VARIABLES.map((v) => (
            <li key={v} className="font-mono">
              {v}
            </li>
          ))}
        </ul>
        <p className="mt-2">
          Use <code>{"{{variavel}}"}</code> no texto. No corpo, coloque{" "}
          <code>{"{{{caucaoClause}}}"}</code> onde a cláusula de caução escolhida
          deve entrar.
        </p>
      </details>

      <FormField label="Corpo do contrato (com o slot da caução)">
        <RichTextEditor value={body} onChange={setBody} />
      </FormField>

      <div className="space-y-4">
        <h3 className="text-sm font-semibold text-muted-foreground">
          Cláusulas de caução (uma por tipo)
        </h3>
        <FormField label="Fixo (depósito único)">
          <RichTextEditor value={fixed} onChange={setFixed} />
        </FormField>
        <FormField label="Parcelada semanal">
          <RichTextEditor value={weekly} onChange={setWeekly} />
        </FormField>
        <FormField label="Parcelada (entrada + saldos)">
          <RichTextEditor value={installments} onChange={setInstallments} />
        </FormField>
      </div>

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
