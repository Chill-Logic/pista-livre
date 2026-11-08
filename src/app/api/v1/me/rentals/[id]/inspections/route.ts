import { NextResponse } from "next/server";
import type { InspectionPhotoInput } from "@/core/inspections/inspection.service";
import { INSPECTION_TYPES, type InspectionType } from "@/core/inspections/inspection.entity";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerCustomer } from "@/lib/api-v1";
import { formFlag, ownOpenRental, readForm } from "../../../me-write";

export const OPTIONS = preflight;

/**
 * POST /api/v1/me/rentals/:id/inspections — multipart/form-data, ALL in one
 * request (an inspection is one event): `type` (FULL|KM, default FULL),
 * `mileage`, `notes?`, one file per photo requirement as `photo_<key>` and each
 * check as `check_<key>` ("true"/"1"/"on" = ok; absent = not ok). Requirements
 * come from GET /me/rentals/:id/sections (vehicle type). KM type takes no
 * photos/checks. Missing required photo → 422; closed rental → 409.
 * → 201 {id}. Same rule as /area-cliente (performedBy LESSEE).
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const customer = await requireBearerCustomer(req);
    const { id } = await params;
    const rental = await ownOpenRental(id, customer.id);
    const form = await readForm(req);

    const type = (String(form.get("type") || "FULL") as InspectionType);
    if (!(INSPECTION_TYPES as readonly string[]).includes(type)) {
      throw new ValidationError("Dados inválidos", { type: "Tipo de vistoria inválido" });
    }
    const mileageRaw = String(form.get("mileage") ?? "").trim();
    const mileage = mileageRaw ? Number(mileageRaw) : null;
    const notes = String(form.get("notes") ?? "").trim() || null;

    const vehicle = await container.vehicles.getById(rental.vehicle.id);
    const requirements = await container.inspectionRequirements.listByVehicleType(
      vehicle.type.id,
    );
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
          checks.push({ key: r.key, label: r.label, value: formFlag(form.get(`check_${r.key}`)) });
        }
      }
    }
    if (missing.length) {
      throw new ValidationError(`Fotos obrigatórias faltando: ${missing.join(", ")}`);
    }

    const inspection = await container.inspections.create({
      vehicleId: rental.vehicle.id,
      rentalId: id,
      type,
      performedBy: "LESSEE",
      performedByCustomerId: customer.id,
      mileage,
      notes,
      photos,
      checks,
    });
    return NextResponse.json({ id: inspection.id }, { status: 201 });
  },
);
