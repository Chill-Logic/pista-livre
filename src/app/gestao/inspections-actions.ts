"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { container } from "@/infra/container";
import { runAction, type ActionState } from "@/lib/action-result";
import { assertStaff } from "@/lib/staff-auth";
import { ValidationError } from "@/core/shared/errors";
import type {
  InspectionPhotoInput,
} from "@/core/inspections/inspection.service";
import type {
  InspectionActor,
  InspectionType,
} from "@/core/inspections/inspection.entity";

export async function createInspectionAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const vehicleId = String(formData.get("vehicleId") ?? "");
  const type = (String(formData.get("type") || "FULL") as InspectionType);
  const performedBy = (String(
    formData.get("performedBy") || "LESSOR",
  ) as InspectionActor);
  const mileageRaw = String(formData.get("mileage") ?? "").trim();
  const mileage = mileageRaw ? Number(mileageRaw) : null;
  const notes = String(formData.get("notes") ?? "").trim() || null;

  let inspectionId: string | null = null;

  const result = await runAction(async () => {
    await assertStaff();
    const vehicle = await container.vehicles.getById(vehicleId);
    const requirements =
      await container.inspectionRequirements.listByVehicleType(
        vehicle.type.id,
      );

    const photos: InspectionPhotoInput[] = [];
    const checks: { key: string; label: string; value: boolean }[] = [];
    const missing: string[] = [];

    if (type === "FULL") {
      for (const req of requirements) {
        if (req.kind === "PHOTO") {
          const file = formData.get(`photo_${req.key}`);
          if (file instanceof File && file.size > 0) {
            photos.push({
              key: req.key,
              label: req.label,
              filename: file.name,
              contentType: file.type,
              body: Buffer.from(await file.arrayBuffer()),
            });
          } else if (req.required) {
            missing.push(req.label);
          }
        } else if (req.kind === "CHECK") {
          checks.push({
            key: req.key,
            label: req.label,
            value: formData.get(`check_${req.key}`) != null,
          });
        }
      }
    }

    if (missing.length) {
      throw new ValidationError(
        `Fotos obrigatórias faltando: ${missing.join(", ")}`,
      );
    }

    const inspection = await container.inspections.create({
      vehicleId,
      type,
      performedBy,
      mileage,
      notes,
      photos,
      checks,
    });
    inspectionId = inspection.id;
  });

  if (!result.ok) return result;

  revalidatePath(`/gestao/veiculos/${vehicleId}`);
  redirect(`/gestao/veiculos/${vehicleId}/vistorias/${inspectionId}`);
}

export async function deleteInspectionAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const inspectionId = String(formData.get("inspectionId") ?? "");
  const vehicleId = String(formData.get("vehicleId") ?? "");

  const result = await runAction(async () => {
    await assertStaff();
    await container.inspections.delete(inspectionId);
  });

  if (!result.ok) return result;

  revalidatePath(`/gestao/veiculos/${vehicleId}`);
  redirect(`/gestao/veiculos/${vehicleId}`);
}
