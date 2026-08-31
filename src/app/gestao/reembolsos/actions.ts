"use server";

import { revalidatePath } from "next/cache";
import { container } from "@/infra/container";
import { assertStaff } from "@/lib/staff-auth";
import { runAction, type ActionState } from "@/lib/action-result";
import {
  missingItemLabels,
  type PixKeyType,
} from "@/core/reimbursements/reimbursement.entity";

/** Only staff may review reimbursements — approving fires a pix-out (transfer). */
async function currentUserId(): Promise<string> {
  const staff = await assertStaff();
  return staff.id;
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

/**
 * Re-check a transfer's real status at the provider (read-back) and settle the
 * request. Lets staff confirm a pix reached PAID/FAILED without waiting for the
 * webhook (useful in sandbox / when the callback URL isn't public yet).
 */
export async function syncReimbursementStatusAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("id") ?? "");

  const result = await runAction(async () => {
    await assertStaff();
    const request = await container.reimbursements.getById(id);
    if (request?.transferId) {
      await container.reimbursements.reconcileTransfer(request.transferId);
    }
  });

  if (result.ok) revalidatePath("/gestao/reembolsos");
  return result;
}

export async function rejectReimbursementAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("id") ?? "");
  const note = String(formData.get("note") ?? "").trim();
  const missing = formData.getAll("missing").map(String);

  const result = await runAction(async () => {
    const userId = await currentUserId();
    // Compose the rejection note from the checklist + free-text observation, so
    // the customer sees exactly what to fix (no extra DB column needed).
    const labels = missingItemLabels(missing);
    const parts: string[] = [];
    if (labels.length) parts.push(`Faltou: ${labels.join(", ")}`);
    if (note) parts.push(note);
    await container.reimbursements.reject(id, userId, parts.join(" — "));
  });

  if (result.ok) revalidatePath("/gestao/reembolsos");
  return result;
}
