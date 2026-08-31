"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { container } from "@/infra/container";
import { assertStaff } from "@/lib/staff-auth";
import { runAction, type ActionState } from "@/lib/action-result";
import { slugify } from "@/core/shared/slug";
import type { CreateProposalTemplateInput } from "@/core/proposals/proposal.dto";

function readInput(formData: FormData): CreateProposalTemplateInput {
  let rows: { label?: string; html?: string }[] = [];
  try {
    rows = JSON.parse(String(formData.get("clauses") ?? "[]"));
  } catch {
    rows = [];
  }
  const clauses = rows
    .filter((r) => r.label?.trim() && r.html?.trim())
    .map((r) => ({
      key: slugify(r.label!),
      label: r.label!.trim(),
      html: r.html!.trim(),
    }));
  return {
    name: String(formData.get("name") ?? ""),
    bodyHtml: String(formData.get("bodyHtml") ?? ""),
    clauses,
    active: formData.get("active") != null,
  };
}

export async function createProposalTemplateAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const result = await runAction(async () => {
    await assertStaff();
    await container.proposalTemplates.create(readInput(formData));
  });
  if (!result.ok) return result;
  revalidatePath("/gestao/modelos-proposta");
  redirect("/gestao/modelos-proposta");
}

export async function updateProposalTemplateAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("templateId") ?? "");
  const result = await runAction(async () => {
    await assertStaff();
    await container.proposalTemplates.update(id, readInput(formData));
  });
  if (!result.ok) return result;
  revalidatePath("/gestao/modelos-proposta");
  redirect("/gestao/modelos-proposta");
}

export async function deleteProposalTemplateAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const result = await runAction(async () => {
    await assertStaff();
    await container.proposalTemplates.delete(
      String(formData.get("templateId") ?? ""),
    );
  });
  if (!result.ok) return result;
  revalidatePath("/gestao/modelos-proposta");
  redirect("/gestao/modelos-proposta");
}
