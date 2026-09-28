"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { container } from "@/infra/container";
import { runAction, type ActionState } from "@/lib/action-result";
import { assertStaff } from "@/lib/staff-auth";
import type { PlanInput } from "@/core/plans/plan.dto";

/** Os itens inclusos chegam como uma linha por item (textarea). */
function readHighlights(formData: FormData): string[] {
  return String(formData.get("highlights") ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 12);
}

function readPlan(formData: FormData): PlanInput {
  return {
    name: String(formData.get("name") ?? ""),
    description: String(formData.get("description") ?? ""),
    rate: Number(formData.get("rate") ?? 0),
    ratePeriod: formData.get("ratePeriod") as never,
    durationMonths: String(formData.get("durationMonths") ?? ""),
    renewable: formData.get("renewable") != null,
    noFidelity: formData.get("noFidelity") != null,
    ownershipAtEnd: formData.get("ownershipAtEnd") != null,
    highlights: readHighlights(formData),
    active: formData.get("active") != null,
    sortOrder: Number(formData.get("sortOrder") ?? 0),
  };
}

export async function createPlanAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let id: string | null = null;
  const result = await runAction(async () => {
    await assertStaff();
    const plan = await container.plans.create(readPlan(formData));
    id = plan.id;
  });
  if (!result.ok) return result;
  revalidatePath("/gestao/planos");
  redirect(`/gestao/planos/${id}`);
}

export async function updatePlanAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("planId") ?? "");
  const result = await runAction(async () => {
    await assertStaff();
    await container.plans.update(id, readPlan(formData));
  });
  if (result.ok) {
    revalidatePath("/gestao/planos");
    revalidatePath(`/gestao/planos/${id}`);
  }
  return result;
}

export async function deletePlanAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("planId") ?? "");
  const result = await runAction(async () => {
    await assertStaff();
    await container.plans.delete(id);
  });
  if (!result.ok) return result;
  revalidatePath("/gestao/planos");
  redirect("/gestao/planos");
}
