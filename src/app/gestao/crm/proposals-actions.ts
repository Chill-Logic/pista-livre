"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ZodError } from "zod";
import { container } from "@/infra/container";
import { assertStaff } from "@/lib/staff-auth";
import { runAction, type ActionState } from "@/lib/action-result";
import { isDomainError } from "@/core/shared/errors";
import type { ProposalInputs } from "@/core/proposals/proposal.entity";

function readInputs(formData: FormData): ProposalInputs {
  const num = (k: string): number | null => {
    const s = String(formData.get(k) ?? "").trim();
    const n = Number(s);
    return s && Number.isFinite(n) ? n : null;
  };
  const str = (k: string): string | null =>
    String(formData.get(k) ?? "").trim() || null;
  return {
    vehicleId: str("vehicleId"),
    rate: num("rate"),
    ratePeriod: str("ratePeriod"),
    cautionTotal: num("cautionTotal"),
    startDate: str("startDate"),
    notes: str("notes"),
  };
}

export interface ProposalDraftState extends ActionState {
  html?: string;
}

/** Monta a prévia (HTML mesclado) da proposta — para o editor TipTap. */
export async function buildProposalDraftAction(
  _prev: ProposalDraftState,
  formData: FormData,
): Promise<ProposalDraftState> {
  try {
    await assertStaff();
    const leadId = String(formData.get("leadId") ?? "");
    const templateId = String(formData.get("templateId") ?? "");
    const selectedClauses = formData.getAll("clauses").map(String);
    const { html } = await container.proposals.buildDraft({
      leadId,
      templateId,
      inputs: readInputs(formData),
      selectedClauses,
    });
    return { ok: true, html };
  } catch (error) {
    if (error instanceof ZodError) {
      return { error: error.issues[0]?.message ?? "Entrada inválida" };
    }
    if (isDomainError(error)) return { error: error.message };
    throw error;
  }
}

/** Resultado da personalização por IA: o HTML reescrito (p/ o editor), ou erro. */
export interface ProposalPersonalizeState extends ActionState {
  html?: string;
}

/**
 * Manda o HTML atual da proposta + as instruções do operador para o assistente
 * de IA e devolve o HTML reescrito. HUMAN-IN-THE-LOOP: nada é persistido aqui —
 * o resultado cai no editor para revisão.
 */
export async function personalizeProposalAction(
  _prev: ProposalPersonalizeState,
  formData: FormData,
): Promise<ProposalPersonalizeState> {
  try {
    await assertStaff();
    const html = String(formData.get("html") ?? "");
    const instructions = String(formData.get("instructions") ?? "");
    const newHtml = await container.contractAssistant.personalize({
      html,
      instructions,
      mode: "proposal",
    });
    return { ok: true, html: newHtml };
  } catch (error) {
    if (error instanceof ZodError) {
      return { error: error.issues[0]?.message ?? "Entrada inválida" };
    }
    if (isDomainError(error)) return { error: error.message };
    return { error: "Falha ao personalizar com a IA. Tente novamente." };
  }
}

/** Emite a proposta: PDF "Proposta de locação" anexado ao lead + Proposal SENT. */
export async function finalizeProposalAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const leadId = String(formData.get("leadId") ?? "");
  const result = await runAction(async () => {
    const staff = await assertStaff();
    const selectedClauses = formData.getAll("clauses").map(String);
    await container.proposals.finalize({
      leadId,
      templateId: String(formData.get("templateId") ?? ""),
      inputs: readInputs(formData),
      selectedClauses,
      editedHtml: String(formData.get("html") ?? ""),
    });
    await container.crm.addActivity(
      leadId,
      "NOTE",
      "Proposta de locação emitida",
      staff.id,
    );
  });
  if (!result.ok) return result;
  revalidatePath(`/gestao/crm/${leadId}`);
  redirect(`/gestao/crm/${leadId}`);
}

export async function rejectProposalAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const leadId = String(formData.get("leadId") ?? "");
  const result = await runAction(async () => {
    const staff = await assertStaff();
    await container.proposals.markRejected(
      String(formData.get("proposalId") ?? ""),
      String(formData.get("reason") ?? ""),
    );
    await container.crm.addActivity(
      leadId,
      "NOTE",
      `Proposta recusada${String(formData.get("reason") ?? "").trim() ? `: ${String(formData.get("reason")).trim()}` : ""}`,
      staff.id,
    );
  });
  if (result.ok) revalidatePath(`/gestao/crm/${leadId}`);
  return result;
}

export async function acceptProposalAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const leadId = String(formData.get("leadId") ?? "");
  const result = await runAction(async () => {
    const staff = await assertStaff();
    await container.proposals.markAccepted(
      String(formData.get("proposalId") ?? ""),
    );
    await container.crm.addActivity(
      leadId,
      "NOTE",
      "Proposta aceita pelo lead",
      staff.id,
    );
  });
  if (result.ok) revalidatePath(`/gestao/crm/${leadId}`);
  return result;
}

export async function deleteProposalAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const leadId = String(formData.get("leadId") ?? "");
  const result = await runAction(async () => {
    await assertStaff();
    await container.proposals.delete(String(formData.get("proposalId") ?? ""));
  });
  if (result.ok) revalidatePath(`/gestao/crm/${leadId}`);
  return result;
}
