"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { container } from "@/infra/container";
import { runAction, type ActionState } from "@/lib/action-result";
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
