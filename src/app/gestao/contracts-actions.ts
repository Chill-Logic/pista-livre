"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ZodError } from "zod";
import { container } from "@/infra/container";
import { runAction, type ActionState } from "@/lib/action-result";
import { isDomainError } from "@/core/shared/errors";
import { assertStaff } from "@/lib/staff-auth";

/** Captures the CNH (persisted on the customer) before emitting the contract. */
export async function saveCnhAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const customerId = String(formData.get("customerId") ?? "");
  const rentalId = String(formData.get("rentalId") ?? "");
  const templateId = String(formData.get("templateId") ?? "");

  const result = await runAction(async () => {
    await assertStaff();
    await container.customers.updateCnh(customerId, {
      driverLicense: String(formData.get("driverLicense") ?? ""),
      driverLicenseIssuedAt: new Date(
        String(formData.get("driverLicenseIssuedAt") ?? ""),
      ),
      driverLicenseValidUntil: new Date(
        String(formData.get("driverLicenseValidUntil") ?? ""),
      ),
    });
  });

  if (!result.ok) return result;

  revalidatePath(`/gestao/clientes/${customerId}`);
  redirect(`/gestao/locacoes/${rentalId}/contrato/novo?template=${templateId}`);
}

/** Snapshot the edited contract, render the PDF and store it on the rental. */
export async function finalizeContractAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const rentalId = String(formData.get("rentalId") ?? "");
  const templateId = String(formData.get("templateId") ?? "");
  const html = String(formData.get("html") ?? "");

  const result = await runAction(async () => {
    await assertStaff();
    await container.contracts.finalize({
      rentalId,
      templateId,
      editedHtml: html,
    });
  });

  if (!result.ok) return result;

  revalidatePath(`/gestao/locacoes/${rentalId}`);
  revalidatePath("/gestao/documentos");
  redirect(`/gestao/locacoes/${rentalId}`);
}

/** Result of an AI personalization: the rewritten HTML (for the editor), or an error. */
export interface PersonalizeState {
  ok?: boolean;
  error?: string;
  html?: string;
}

/**
 * Sends the current contract HTML + the operator's instructions to the AI
 * assistant and returns the rewritten HTML. HUMAN-IN-THE-LOOP: nothing is
 * persisted here — the caller drops the result into the editor for review.
 */
export async function personalizeContractAction(
  _prev: PersonalizeState,
  formData: FormData,
): Promise<PersonalizeState> {
  const html = String(formData.get("html") ?? "");
  const instructions = String(formData.get("instructions") ?? "");

  try {
    await assertStaff();
    const newHtml = await container.contractAssistant.personalize({
      html,
      instructions,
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

export async function deleteContractAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("contractId") ?? "");
  const rentalId = String(formData.get("rentalId") ?? "");

  const result = await runAction(async () => {
    await assertStaff();
    await container.contracts.delete(id);
  });

  if (result.ok) {
    revalidatePath(`/gestao/locacoes/${rentalId}`);
    revalidatePath("/gestao/documentos");
  }
  return result;
}
