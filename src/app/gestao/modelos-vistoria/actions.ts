"use server";

import { revalidatePath } from "next/cache";
import { container } from "@/infra/container";
import { runAction, type ActionState } from "@/lib/action-result";
import { assertStaff } from "@/lib/staff-auth";
import type { InspectionItemKind } from "@/core/inspections/inspection.entity";

export async function createRequirementAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const vehicleTypeId = String(formData.get("vehicleTypeId") ?? "");
  const label = String(formData.get("label") ?? "");
  const kind = (String(formData.get("kind") || "PHOTO") as InspectionItemKind);
  const required = formData.get("required") != null;

  const result = await runAction(async () => {
    await assertStaff();
    const existing =
      await container.inspectionRequirements.listByVehicleType(vehicleTypeId);
    await container.inspectionRequirements.create({
      vehicleTypeId,
      label,
      kind,
      required,
      position: existing.length,
    });
  });

  if (result.ok) revalidatePath(`/gestao/modelos-vistoria/${vehicleTypeId}`);
  return result;
}

export async function deleteRequirementAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("requirementId") ?? "");
  const vehicleTypeId = String(formData.get("vehicleTypeId") ?? "");

  const result = await runAction(async () => {
    await assertStaff();
    await container.inspectionRequirements.delete(id);
  });

  if (result.ok) revalidatePath(`/gestao/modelos-vistoria/${vehicleTypeId}`);
  return result;
}

export async function updatePolicyAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const result = await runAction(async () => {
    await assertStaff();
    await container.inspectionPolicy.update({
      fullEveryDays: Number(formData.get("fullEveryDays")),
      kmEveryDays: Number(formData.get("kmEveryDays")),
      kmEveryKm: Number(formData.get("kmEveryKm")),
      kmOnMaintenance: formData.get("kmOnMaintenance") != null,
    });
  });

  if (result.ok) revalidatePath("/gestao/modelos");
  return result;
}
