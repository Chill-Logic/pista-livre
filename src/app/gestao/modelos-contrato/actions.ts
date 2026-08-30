"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { container } from "@/infra/container";
import { runAction, type ActionState } from "@/lib/action-result";
import { assertStaff } from "@/lib/staff-auth";
import type { CreateContractTemplateInput } from "@/core/contracts/contract-template.dto";

function readTemplateInput(formData: FormData): CreateContractTemplateInput {
  return {
    name: String(formData.get("name") ?? ""),
    bodyHtml: String(formData.get("bodyHtml") ?? ""),
    caucaoClauses: {
      FIXED: String(formData.get("caucao_FIXED") ?? ""),
      WEEKLY: String(formData.get("caucao_WEEKLY") ?? ""),
      INSTALLMENTS: String(formData.get("caucao_INSTALLMENTS") ?? ""),
    },
    active: formData.get("active") ? true : false,
  };
}

export async function createTemplateAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let templateId: string | null = null;

  const result = await runAction(async () => {
    await assertStaff();
    const tpl = await container.contractTemplates.create(
      readTemplateInput(formData),
    );
    templateId = tpl.id;
  });

  if (!result.ok) return result;

  revalidatePath("/gestao/modelos");
  redirect(`/gestao/modelos-contrato/${templateId}`);
}

export async function updateTemplateAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("templateId") ?? "");

  const result = await runAction(async () => {
    await assertStaff();
    await container.contractTemplates.update(id, readTemplateInput(formData));
  });

  if (!result.ok) return result;

  revalidatePath("/gestao/modelos");
  revalidatePath(`/gestao/modelos-contrato/${id}`);
  redirect("/gestao/modelos");
}

export async function deleteTemplateAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("templateId") ?? "");

  const result = await runAction(async () => {
    await assertStaff();
    await container.contractTemplates.delete(id);
  });

  if (!result.ok) return result;

  revalidatePath("/gestao/modelos");
  redirect("/gestao/modelos");
}
