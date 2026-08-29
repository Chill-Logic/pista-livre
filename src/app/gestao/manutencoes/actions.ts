"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { container } from "@/infra/container";
import { auth } from "@/lib/auth";
import { runAction, type ActionState } from "@/lib/action-result";
import { safeInternalPath } from "@/lib/safe-redirect";
import { ValidationError } from "@/core/shared/errors";
import type { CreateMaintenanceInput } from "@/core/maintenances/maintenance.dto";

export async function createMaintenanceAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const vehicleId = String(formData.get("vehicleId") ?? "");
  const rentalId = (formData.get("rentalId") as string) || null;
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
  const provider = String(formData.get("provider") ?? "");
  const description = String(formData.get("description") ?? "");

  let maintenanceId: string | null = null;

  const result = await runAction(async () => {
    if (!performedAtRaw) {
      throw new ValidationError("Informe a data da manutenção");
    }
    const session = await auth();
    const performedByUserId = session?.user?.id ?? null;

    const maintenance = await container.maintenances.create({
      vehicleId,
      rentalId,
      type,
      performedAt: new Date(performedAtRaw),
      services,
      serviceDetails: Object.keys(serviceDetails).length ? serviceDetails : null,
      mileage: mileageRaw ? Number(mileageRaw) : null,
      cost: costRaw ? Number(costRaw) : null,
      provider,
      description,
      performedByUserId,
    } as CreateMaintenanceInput);
    maintenanceId = maintenance.id;
  });

  if (!result.ok) return result;

  revalidatePath(`/gestao/veiculos/${vehicleId}`);
  if (rentalId) revalidatePath(`/gestao/locacoes/${rentalId}`);
  revalidatePath("/gestao/manutencoes");
  redirect(`/gestao/manutencoes/${maintenanceId}`);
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
