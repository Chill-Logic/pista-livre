"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { container } from "@/infra/container";
import { UnauthorizedError } from "@/core/shared/errors";
import { runAction, type ActionState } from "@/lib/action-result";
import type { PixKeyType } from "@/core/reimbursements/reimbursement.entity";

async function currentUserId(): Promise<string> {
  const session = await auth();
  const id = session?.user?.id;
  if (!id) throw new UnauthorizedError("Sessão expirada");
  return id;
}

export async function approveReimbursementAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("id") ?? "");
  const pixKey = String(formData.get("pixKey") ?? "").trim();
  const pixKeyType = String(formData.get("pixKeyType") ?? "") as PixKeyType;

  const result = await runAction(async () => {
    const userId = await currentUserId();
    await container.reimbursements.approve(id, userId, {
      pixKey: pixKey || undefined,
      pixKeyType: pixKeyType || undefined,
    });
  });

  if (result.ok) revalidatePath("/gestao/reembolsos");
  return result;
}

export async function rejectReimbursementAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("id") ?? "");
  const note = String(formData.get("note") ?? "");

  const result = await runAction(async () => {
    const userId = await currentUserId();
    await container.reimbursements.reject(id, userId, note);
  });

  if (result.ok) revalidatePath("/gestao/reembolsos");
  return result;
}
