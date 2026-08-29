"use server";

import { revalidatePath } from "next/cache";
import { container } from "@/infra/container";
import { runAction, type ActionState } from "@/lib/action-result";

function reviewVehicle(vehicleId: string): void {
  revalidatePath(`/gestao/veiculos/${vehicleId}`);
  revalidatePath("/gestao"); // painel usa os custos
}

export async function createFinancingAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const vehicleId = String(formData.get("vehicleId") ?? "");
  const result = await runAction(async () => {
    await container.financings.create({
      vehicleId,
      label: String(formData.get("label") ?? ""),
      monthlyAmount: Number(formData.get("monthlyAmount") ?? 0),
      remainingInstallments: Number(formData.get("remainingInstallments") ?? 0),
      active: formData.get("active") != null,
    });
  });
  if (result.ok) reviewVehicle(vehicleId);
  return result;
}

export async function updateFinancingAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("financingId") ?? "");
  const vehicleId = String(formData.get("vehicleId") ?? "");
  const result = await runAction(async () => {
    await container.financings.update(id, {
      label: String(formData.get("label") ?? ""),
      monthlyAmount: Number(formData.get("monthlyAmount") ?? 0),
      remainingInstallments: Number(formData.get("remainingInstallments") ?? 0),
      active: formData.get("active") != null,
    });
  });
  if (result.ok) reviewVehicle(vehicleId);
  return result;
}

export async function deleteFinancingAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("financingId") ?? "");
  const vehicleId = String(formData.get("vehicleId") ?? "");
  const result = await runAction(async () => {
    await container.financings.delete(id);
  });
  if (result.ok) reviewVehicle(vehicleId);
  return result;
}
