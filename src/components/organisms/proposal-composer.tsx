"use client";

import { useActionState, useEffect, useState } from "react";
import Link from "next/link";
import { ActionForm } from "@/components/molecules/action-form";
import { Button } from "@/components/atoms/button";
import { InputField } from "@/components/molecules/input-field";
import { SelectField } from "@/components/molecules/select-field";
import { MoneyField } from "@/components/molecules/money-field";
import { FormField } from "@/components/molecules/form-field";
import { Checkbox } from "@/components/atoms/checkbox";
import { Textarea } from "@/components/atoms/textarea";
import { RichTextEditor } from "@/components/molecules/rich-text-editor";
import { CopyProposalButton } from "@/components/molecules/copy-proposal-button";
import type { SelectOption } from "@/components/molecules/select-field";
import type { ProposalClause } from "@/core/proposals/proposal.entity";
import { RATE_PERIODS } from "@/core/vehicles/vehicle.entity";
import { ratePeriodLabel } from "@/lib/labels";
import type { ActionState } from "@/lib/action-result";
import {
  buildProposalDraftAction,
  finalizeProposalAction,
  type ProposalDraftState,
} from "@/app/gestao/crm/proposals-actions";

/**
 * Compositor da "Proposta de locação": preenche veículo + termos + marca as
 * cláusulas, gera a prévia (HTML mesclado) num editor TipTap e emite o PDF.
 */
export function ProposalComposer({
  leadId,
  templateId,
  clauses,
  vehicleOptions,
  companyLegalName,
}: {
  leadId: string;
  templateId: string;
  clauses: ProposalClause[];
  vehicleOptions: SelectOption[];
  companyLegalName: string;
}) {
  const [vehicleId, setVehicleId] = useState("");
  const [rate, setRate] = useState(0);
  const [ratePeriod, setRatePeriod] = useState("WEEKLY");
  const [cautionTotal, setCautionTotal] = useState(0);
  const [startDate, setStartDate] = useState("");
  const [notes, setNotes] = useState("");
  const [selected, setSelected] = useState<string[]>(clauses.map((c) => c.key));
  const [editedHtml, setEditedHtml] = useState("");

  const [draftState, draftDispatch, draftPending] = useActionState<
    ProposalDraftState,
    FormData
  >(buildProposalDraftAction, {});
  const [finalState, finalDispatch, finalPending] = useActionState<
    ActionState,
    FormData
  >(finalizeProposalAction, {});

  useEffect(() => {
    if (draftState.html) setEditedHtml(draftState.html);
  }, [draftState.html]);

  const toggleClause = (key: string) =>
    setSelected((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );

  // Campos escondidos (o estado dos inputs) — repetidos nas duas fases (prévia
  // e emissão), já que a fase 2 é um form separado.
  const hidden = (
    <>
      <input type="hidden" name="leadId" value={leadId} />
      <input type="hidden" name="templateId" value={templateId} />
      <input type="hidden" name="vehicleId" value={vehicleId} />
      <input type="hidden" name="rate" value={rate > 0 ? rate : ""} />
      <input type="hidden" name="ratePeriod" value={ratePeriod} />
      <input
        type="hidden"
        name="cautionTotal"
        value={cautionTotal > 0 ? cautionTotal : ""}
      />
      <input type="hidden" name="startDate" value={startDate} />
      <input type="hidden" name="notes" value={notes} />
      {selected.map((key) => (
        <input key={key} type="hidden" name="clauses" value={key} />
      ))}
    </>
  );

  return (
    <div className="space-y-6">
      {/* Entradas (fora dos forms — só atualizam o estado). */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <SelectField
          label="Veículo"
          value={vehicleId}
          onValueChange={setVehicleId}
          placeholder="Selecione o veículo"
          options={vehicleOptions}
        />
        <SelectField
          label="Periodicidade do aluguel"
          value={ratePeriod}
          onValueChange={setRatePeriod}
          options={RATE_PERIODS.map((p) => ({
            value: p,
            label: ratePeriodLabel(p),
          }))}
        />
        <MoneyField
          label="Valor do aluguel (R$)"
          name="_rate"
          onValueChange={setRate}
        />
        <MoneyField
          label="Caução (R$) — opcional"
          name="_caution"
          onValueChange={setCautionTotal}
        />
        <InputField
          label="Início previsto — opcional"
          type="date"
          value={startDate}
          onChange={(e) => setStartDate(e.target.value)}
        />
      </div>

      <FormField label="Observação — opcional">
        <Textarea
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Ex.: condições especiais desta proposta"
        />
      </FormField>

      {clauses.length > 0 ? (
        <FormField label="Cláusulas da proposta">
          <div className="space-y-2 rounded-lg border p-3">
            {clauses.map((c) => (
              <label key={c.key} className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={selected.includes(c.key)}
                  onChange={() => toggleClause(c.key)}
                />
                {c.label}
              </label>
            ))}
          </div>
        </FormField>
      ) : null}

      {/* Fase 1: gerar prévia */}
      <ActionForm action={draftDispatch} className="space-y-2">
        {hidden}
        {draftState.error ? (
          <p className="text-sm text-destructive">{draftState.error}</p>
        ) : null}
        <div className="flex justify-end">
          <Button type="submit" variant="outline" disabled={draftPending}>
            {draftPending
              ? "Gerando prévia…"
              : draftState.html
                ? "Regerar prévia"
                : "Gerar prévia"}
          </Button>
        </div>
      </ActionForm>

      {/* Fase 2: revisar (TipTap) e emitir */}
      {draftState.html ? (
        <div className="space-y-4 border-t pt-6">
          <p className="text-sm text-muted-foreground">
            Revise a proposta abaixo. Você pode ajustar o texto antes de emitir;
            o que estiver aqui será congelado no PDF.
          </p>
          <RichTextEditor value={draftState.html} onChange={setEditedHtml} />

          <ActionForm action={finalDispatch} className="space-y-2">
            {hidden}
            <input type="hidden" name="html" value={editedHtml} />
            {finalState.error ? (
              <p className="text-sm text-destructive">{finalState.error}</p>
            ) : null}
            <div className="flex flex-wrap justify-end gap-2">
              <Button asChild variant="ghost">
                <Link href={`/gestao/crm/${leadId}`}>Cancelar</Link>
              </Button>
              <CopyProposalButton
                html={editedHtml}
                companyLegalName={companyLegalName}
              />
              <Button type="submit" disabled={finalPending}>
                {finalPending ? "Gerando PDF…" : "Emitir (gerar PDF)"}
              </Button>
            </div>
          </ActionForm>
        </div>
      ) : null}
    </div>
  );
}
