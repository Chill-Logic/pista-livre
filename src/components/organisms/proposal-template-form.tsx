"use client";

import { useActionState, useState } from "react";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import { Checkbox } from "@/components/atoms/checkbox";
import { InputField } from "@/components/molecules/input-field";
import { FormField } from "@/components/molecules/form-field";
import { Input } from "@/components/atoms/input";
import { Textarea } from "@/components/atoms/textarea";
import { RichTextEditor } from "@/components/molecules/rich-text-editor";
import type { ActionState } from "@/lib/action-result";
import type { ProposalTemplate } from "@/core/proposals/proposal.entity";

const VARIABLES = [
  "lead.name, .phone, .email",
  "vehicle.brandModel, .year, .color, .plate, .km",
  "proposal.rate, .ratePeriod, .cautionTotal, .startDate, .notes, .place",
  "company.legalName, .cnpj, .address, .zip, .representative, .city",
];

interface ClauseRow {
  label: string;
  html: string;
}

export function ProposalTemplateForm({
  action,
  template,
  submitLabel = "Salvar",
}: {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  template?: ProposalTemplate;
  submitLabel?: string;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    action,
    {},
  );

  const [body, setBody] = useState(template?.bodyHtml ?? "");
  const [clauses, setClauses] = useState<ClauseRow[]>(
    template?.clauses.map((c) => ({ label: c.label, html: c.html })) ?? [],
  );

  const setRow = (i: number, patch: Partial<ClauseRow>) =>
    setClauses((prev) => prev.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const addRow = () =>
    setClauses((prev) => [...prev, { label: "", html: "" }]);
  const removeRow = (i: number) =>
    setClauses((prev) => prev.filter((_, j) => j !== i));

  return (
    <ActionForm action={formAction} className="space-y-6">
      {template ? (
        <input type="hidden" name="templateId" value={template.id} />
      ) : null}
      <input type="hidden" name="bodyHtml" value={body} />
      <input type="hidden" name="clauses" value={JSON.stringify(clauses)} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <InputField
          label="Nome do modelo"
          name="name"
          required
          defaultValue={template?.name}
        />
        <label className="flex items-center gap-2 pt-6 text-sm">
          <Checkbox name="active" defaultChecked={template?.active ?? true} />
          Ativo (disponível para emitir propostas)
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
          <code>{"{{{clauses}}}"}</code> onde as cláusulas marcadas devem entrar.
        </p>
      </details>

      <FormField label="Corpo da proposta (com o slot {{{clauses}}})">
        <RichTextEditor value={body} onChange={setBody} />
      </FormField>

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-muted-foreground">
            Cláusulas opcionais (viram checkbox na emissão)
          </h3>
          <Button type="button" variant="outline" size="sm" onClick={addRow}>
            + Adicionar cláusula
          </Button>
        </div>
        {clauses.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nenhuma cláusula. A proposta sai só com o corpo.
          </p>
        ) : (
          clauses.map((c, i) => (
            <div key={i} className="space-y-2 rounded-lg border p-3">
              <div className="flex items-center gap-2">
                <Input
                  placeholder="Título da cláusula (ex.: Manutenção)"
                  value={c.label}
                  onChange={(e) => setRow(i, { label: e.target.value })}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-muted-foreground hover:text-destructive"
                  onClick={() => removeRow(i)}
                >
                  Remover
                </Button>
              </div>
              <Textarea
                rows={3}
                placeholder="HTML da cláusula (pode usar {{variaveis}})"
                value={c.html}
                onChange={(e) => setRow(i, { html: e.target.value })}
              />
            </div>
          ))
        )}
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
