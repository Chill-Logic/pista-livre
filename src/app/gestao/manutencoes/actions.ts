"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { container } from "@/infra/container";
import { assertStaff } from "@/lib/staff-auth";
import { runAction, type ActionState } from "@/lib/action-result";
import { safeInternalPath } from "@/lib/safe-redirect";
import { ValidationError } from "@/core/shared/errors";
import type {
  CreateMaintenanceInput,
  UpdateMaintenanceInput,
} from "@/core/maintenances/maintenance.dto";

/** Shared descriptive fields read from the maintenance form. */
function readMaintenanceFields(formData: FormData) {
  const type = String(formData.get("type") || "CORRECTIVE");
  const performedAtRaw = String(formData.get("performedAt") ?? "").trim();
  const services = formData.getAll("services").map(String);
  // Per-service spec: svcDetail_<CODE> — only for the checked services.
  const serviceDetails: Record<string, string> = {};
  for (const code of services) {
    const detail = String(formData.get(`svcDetail_${code}`) ?? "").trim();
    if (detail) serviceDetails[code] = detail;
  }
  const mileageRaw = String(formData.get("mileage") ?? "").trim();
  const costRaw = String(formData.get("cost") ?? "").trim();

  if (!performedAtRaw) {
    throw new ValidationError("Informe a data da manutenção");
  }

  return {
    type,
    performedAt: new Date(performedAtRaw),
    services,
    serviceDetails: Object.keys(serviceDetails).length ? serviceDetails : null,
    mileage: mileageRaw ? Number(mileageRaw) : null,
    cost: costRaw ? Number(costRaw) : null,
    provider: String(formData.get("provider") ?? ""),
    description: String(formData.get("description") ?? ""),
  };
}

export async function createMaintenanceAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const vehicleId = String(formData.get("vehicleId") ?? "");
  const rentalId = (formData.get("rentalId") as string) || null;

  let maintenanceId: string | null = null;

  const result = await runAction(async () => {
    const staff = await assertStaff();
    const performedByUserId = staff.id;

    const maintenance = await container.maintenances.create({
      vehicleId,
      rentalId,
      performedByUserId,
      ...readMaintenanceFields(formData),
    } as CreateMaintenanceInput);
    maintenanceId = maintenance.id;
  });

  if (!result.ok) return result;

  revalidatePath(`/gestao/veiculos/${vehicleId}`);
  if (rentalId) revalidatePath(`/gestao/locacoes/${rentalId}`);
  revalidatePath("/gestao/manutencoes");
  redirect(`/gestao/manutencoes/${maintenanceId}`);
}

export async function updateMaintenanceAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("maintenanceId") ?? "");
  const vehicleId = String(formData.get("vehicleId") ?? "");
  const rentalId = (formData.get("rentalId") as string) || null;

  const result = await runAction(async () => {
    await assertStaff();
    await container.maintenances.update(
      id,
      readMaintenanceFields(formData) as UpdateMaintenanceInput,
    );
  });

  if (!result.ok) return result;

  revalidatePath(`/gestao/manutencoes/${id}`);
  if (vehicleId) revalidatePath(`/gestao/veiculos/${vehicleId}`);
  if (rentalId) revalidatePath(`/gestao/locacoes/${rentalId}`);
  revalidatePath("/gestao/manutencoes");
  redirect(`/gestao/manutencoes/${id}`);
}

export async function deleteMaintenanceAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = String(formData.get("maintenanceId") ?? "");
  const returnTo = safeInternalPath(
    formData.get("returnTo"),
    "/gestao/manutencoes",
  );

  const result = await runAction(async () => {
    await assertStaff();
    // Remove the maintenance's documents (bank + bucket) first, no orphans.
    const docs = await container.documents.listByOwner("MAINTENANCE", id);
    for (const doc of docs) {
      await container.documents.delete(doc.id);
    }
    await container.maintenances.delete(id);
  });

  if (!result.ok) return result;

  revalidatePath("/gestao/manutencoes");
  redirect(returnTo);
}
