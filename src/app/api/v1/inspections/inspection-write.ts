import type { InspectionPhotoInput } from "@/core/inspections/inspection.service";
import { INSPECTION_TYPES, type InspectionType } from "@/core/inspections/inspection.entity";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";

/** Multipart booleans: "true"/"1"/"on" (a checked box) → true; else false. */
const flag = (value: FormDataEntryValue | null) =>
  typeof value === "string" && ["true", "1", "on"].includes(value.toLowerCase());

/**
 * An inspection's multipart body, by the vehicle type's requirements — the same
 * reading the gestão and the portal forms do: `type` (FULL|KM), `mileage`,
 * `notes?`, a file per photo requirement as `photo_<key>` and each check as
 * `check_<key>`. KM takes no photos/checks. Missing required photo → 422.
 */
export async function readInspectionForm(form: FormData, vehicleId: string) {
  const type = String(form.get("type") || "FULL") as InspectionType;
  if (!(INSPECTION_TYPES as readonly string[]).includes(type)) {
    throw new ValidationError("Dados inválidos", { type: "Tipo de vistoria inválido" });
  }
  const mileageRaw = String(form.get("mileage") ?? "").trim();
  const mileage = mileageRaw ? Number(mileageRaw) : null;
  const notes = String(form.get("notes") ?? "").trim() || null;

  const vehicle = await container.vehicles.getById(vehicleId);
  const requirements = await container.inspectionRequirements.listByVehicleType(vehicle.type.id);
  const photos: InspectionPhotoInput[] = [];
  const checks: { key: string; label: string; value: boolean }[] = [];
  const missing: string[] = [];
  if (type === "FULL") {
    for (const r of requirements) {
      if (r.kind === "PHOTO") {
        const file = form.get(`photo_${r.key}`);
        if (file instanceof File && file.size > 0) {
          photos.push({
            key: r.key,
            label: r.label,
            filename: file.name,
            contentType: file.type,
            body: Buffer.from(await file.arrayBuffer()),
          });
        } else if (r.required) {
          missing.push(r.label);
        }
      } else if (r.kind === "CHECK") {
        checks.push({ key: r.key, label: r.label, value: flag(form.get(`check_${r.key}`)) });
      }
    }
  }
  if (missing.length) {
    throw new ValidationError(`Fotos obrigatórias faltando: ${missing.join(", ")}`);
  }
  return { type, mileage, notes, photos, checks };
}
