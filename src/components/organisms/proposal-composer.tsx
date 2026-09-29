"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Sparkles, Eye } from "lucide-react";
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
import { maskPhone } from "@/lib/masks";
import { ratePeriodLabel } from "@/lib/labels";
import type { ActionState } from "@/lib/action-result";
import {
  buildProposalDraftAction,
  finalizeProposalAction,
  personalizeProposalAction,
  type ProposalDraftState,
  type ProposalPersonalizeState,
} from "@/app/gestao/crm/proposals-actions";

/**
 * Compositor da "Proposta de locação": preenche veículo + termos + marca as
 * cláusulas, gera a prévia (HTML mesclado) num editor TipTap e emite o PDF.
 *
 * Sem `leadId` a proposta é AVULSA: o destinatário é digitado aqui e congela na
 * própria proposta (é o que alimenta as variáveis {{lead.*}} do modelo).
 */
export function ProposalComposer({
  leadId,
  templateId,
  clauses,
  vehicleOptions,
  companyLegalName,
  aiEnabled = false,
}: {
  /** null/ausente = proposta avulsa (sem lead). */
  leadId?: string | null;
  templateId: string;
  clauses: ProposalClause[];
  vehicleOptions: SelectOption[];
  companyLegalName: string;
  aiEnabled?: boolean;
}) {
  const [recipientName, setRecipientName] = useState("");
  const [recipientPhone, setRecipientPhone] = useState("");
  const [recipientEmail, setRecipientEmail] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [rate, setRate] = useState(0);
  const [ratePeriod, setRatePeriod] = useState("WEEKLY");
  const [cautionTotal, setCautionTotal] = useState(0);
  const [startDate, setStartDate] = useState("");
  const [notes, setNotes] = useState("");
  const [selected, setSelected] = useState<string[]>(clauses.map((c) => c.key));
  const [editedHtml, setEditedHtml] = useState("");
  const [reload, setReload] = useState(0);
  const [instructions, setInstructions] = useState("");
  const [previewing, setPreviewing] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const [draftState, draftDispatch, draftPending] = useActionState<
    ProposalDraftState,
    FormData
  >(buildProposalDraftAction, {});
  const [finalState, finalDispatch, finalPending] = useActionState<
    ActionState,
    FormData
  >(finalizeProposalAction, {});
  const [aiState, aiDispatch, aiPending] = useActionState<
    ProposalPersonalizeState,
    FormData
  >(personalizeProposalAction, {});

  // Load a freshly built draft into the editor (once per result).
  const draftRef = useRef<ProposalDraftState | null>(null);
  useEffect(() => {
    if (draftState.html && draftRef.current !== draftState) {
      draftRef.current = draftState;
      setEditedHtml(draftState.html);
      setReload((n) => n + 1);
    }
  }, [draftState]);

  // Load an AI-personalized version into the editor (once per result).
  const aiRef = useRef<ProposalPersonalizeState | null>(null);
  useEffect(() => {
    if (aiState.ok && aiState.html && aiRef.current !== aiState) {
      aiRef.current = aiState;
      setEditedHtml(aiState.html);
      setReload((n) => n + 1);
    }
  }, [aiState]);

  // Preview the proposal PDF without emitting (opens the tab on the click gesture).
  async function handlePreview() {
    setPreviewError(null);
    setPreviewing(true);
    const win = window.open("", "_blank");
    try {
      const res = await fetch("/api/proposals/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ html: editedHtml }),
      });
      if (!res.ok) {
        win?.close();
        setPreviewError((await res.text().catch(() => "")) || "Falha ao gerar a prévia.");
        return;
      }
      const url = URL.createObjectURL(await res.blob());
      if (win) win.location.href = url;
      else window.open(url, "_blank");
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      win?.close();
      setPreviewError("Falha ao gerar a prévia. Tente novamente.");
    } finally {
      setPreviewing(false);
    }
  }

  const toggleClause = (key: string) =>
    setSelected((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );

  // Campos escondidos (o estado dos inputs) — repetidos nas duas fases (prévia
  // e emissão), já que a fase 2 é um form separado.
  const standalone = !leadId;
  const backHref = leadId ? `/gestao/crm/${leadId}` : "/gestao/propostas";
  // Avulsa sem nome não gera prévia: o PDF sairia endereçado a ninguém (o
  // servidor recusa do mesmo jeito; aqui é só pra não esbarrar no erro).
  const missingRecipient = standalone && !recipientName.trim();

  const hidden = (
    <>
      {leadId ? <input type="hidden" name="leadId" value={leadId} /> : null}
      {standalone ? (
        <>
          <input type="hidden" name="recipientName" value={recipientName} />
          <input type="hidden" name="recipientPhone" value={recipientPhone} />
          <input type="hidden" name="recipientEmail" value={recipientEmail} />
        </>
      ) : null}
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
      {/* Destinatário: só na avulsa — com lead, o nome/telefone vêm dele. */}
      {standalone ? (
        <div className="space-y-4 rounded-lg border p-4">
          <div>
            <p className="text-sm font-medium">Para quem é a proposta</p>
            <p className="text-xs text-muted-foreground">
              Esta proposta não está ligada a nenhum lead. O contato fica
              guardado nela mesma.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <InputField
              label="Nome"
              value={recipientName}
              onChange={(e) => setRecipientName(e.target.value)}
              placeholder="Nome de quem vai receber"
              required
            />
            <InputField
              label="Telefone — opcional"
              value={recipientPhone}
              onChange={(e) => setRecipientPhone(maskPhone(e.target.value))}
              placeholder="(00) 00000-0000"
            />
            <InputField
              label="E-mail — opcional"
              type="email"
              value={recipientEmail}
              onChange={(e) => setRecipientEmail(e.target.value)}
            />
          </div>
        </div>
      ) : null}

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
          <Button
            type="submit"
            variant="outline"
            disabled={draftPending || missingRecipient}
          >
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
          {aiEnabled ? (
            <form
              action={aiDispatch}
              className="space-y-2 rounded-lg border border-primary/30 bg-primary/5 p-3"
            >
              <input type="hidden" name="html" value={editedHtml} />
              <div className="flex items-center gap-2 text-sm font-medium">
                <Sparkles className="h-4 w-4 text-primary" /> Personalizar com IA
              </div>
              <p className="text-xs text-muted-foreground">
                Descreva os ajustes/acordos desta proposta. A IA reescreve o texto
                abaixo; você revisa antes de emitir.
              </p>
              <Textarea
                name="instructions"
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                rows={3}
                placeholder="Ex.: plano fidelidade de 30 meses; aluguel R$ 490 aos sábados; caução abatida na transferência."
              />
              {aiState.error ? (
                <p className="text-sm text-destructive">{aiState.error}</p>
              ) : null}
              <div className="flex justify-end">
                <Button
                  type="submit"
                  variant="outline"
                  size="sm"
                  disabled={aiPending || !instructions.trim()}
                >
                  {aiPending ? "Personalizando…" : "Personalizar com IA"}
                </Button>
              </div>
            </form>
          ) : null}

          <p className="text-sm text-muted-foreground">
            Revise a proposta abaixo. Você pode ajustar o texto antes de emitir;
            o que estiver aqui será congelado no PDF.
          </p>
          <RichTextEditor
            value={editedHtml}
            onChange={setEditedHtml}
            reload={reload}
          />

          <ActionForm action={finalDispatch} className="space-y-2">
            {hidden}
            <input type="hidden" name="html" value={editedHtml} />
            {finalState.error ? (
              <p className="text-sm text-destructive">{finalState.error}</p>
            ) : null}
            {previewError ? (
              <p className="text-sm text-destructive">{previewError}</p>
            ) : null}
            <div className="flex flex-wrap justify-end gap-2">
              <Button asChild variant="ghost">
                <Link href={backHref}>Cancelar</Link>
              </Button>
              <CopyProposalButton
                html={editedHtml}
                companyLegalName={companyLegalName}
              />
              <Button
                type="button"
                variant="outline"
                onClick={handlePreview}
                disabled={previewing || finalPending}
              >
                <Eye className="mr-1 h-4 w-4" />
                {previewing ? "Gerando prévia…" : "Visualizar PDF"}
              </Button>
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
