import {
  MAINTENANCE_REQUEST_KINDS,
  type MaintenanceRequest,
  type MaintenanceRequestKind,
} from "@/core/maintenance-requests/maintenance-request.entity";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";

/**
 * Files the dashboard photo of a NEW request. Without it the request doesn't
 * stand (the km and the photo are required): if storing fails, it is undone.
 */
export async function attachOdometerPhoto(
  request: MaintenanceRequest,
  photo: { filename: string; contentType: string; body: Buffer },
  uploadedByCustomerId: string | null,
): Promise<void> {
  const categories = await container.documentCategories.listForOwner("MAINTENANCE_REQUEST");
  const category = categories.find((c) => c.slug === "painel-hodometro") ?? null;
  try {
    await container.documents.attach({
      ownerType: "MAINTENANCE_REQUEST",
      ownerId: request.id,
      categoryId: category?.id ?? null,
      filename: photo.filename || "painel.jpg",
      contentType: photo.contentType,
      body: photo.body,
      uploadedByCustomerId,
    });
  } catch (error) {
    await container.maintenanceRequests.delete(request.id).catch(() => undefined);
    throw error;
  }
}

/** The photo must be an image: checked before anything is saved. */
export function checkOdometerPhoto(photo: { type: string } | null | undefined): string | null {
  if (!photo) return "Envie a foto do painel (hodômetro)";
  if (!photo.type.startsWith("image/")) return "A foto do painel precisa ser uma imagem";
  return null;
}

/** Reads the km typed as "12.345" / "12345 km". */
export function readMileage(value: unknown): number {
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits ? Number(digits) : NaN;
}

/** `kind` from a form/body: PREVENTIVE | CORRECTIVE, or null (absent/invalid). */
export function readKind(value: unknown): MaintenanceRequestKind | null {
  const v = String(value ?? "").trim().toUpperCase();
  return (MAINTENANCE_REQUEST_KINDS as readonly string[]).includes(v) ? (v as MaintenanceRequestKind) : null;
}

/**
 * Copies the request's files (dashboard photo, photos) into the maintenance,
 * under the category of the same name. A COPY (own bytes): deleting one never
 * takes the other. Returns how many were copied.
 */
export async function copyRequestFilesToMaintenance(requestId: string, maintenanceId: string): Promise<number> {
  const docs = await container.documents.listByOwner("MAINTENANCE_REQUEST", requestId);
  if (!docs.length) return 0;
  const categories = await prisma.documentCategory.findMany({ where: { ownerType: "MAINTENANCE" } });
  let copied = 0;
  for (const doc of docs) {
    const body = await container.documents.readFile(doc.storageKey);
    if (!body) continue;
    await container.documents.attach({
      ownerType: "MAINTENANCE",
      ownerId: maintenanceId,
      categoryId: categories.find((c) => c.slug === doc.category?.slug)?.id ?? null,
      filename: doc.filename,
      contentType: doc.contentType,
      body,
    });
    copied += 1;
  }
  return copied;
}

/**
 * "Virou manutenção": links the request to a maintenance of the same vehicle
 * and, the first time, copies the km (when the maintenance has none) and the
 * photos. The link is recorded first; a copy that fails doesn't undo it.
 */
export async function linkRequestToMaintenance(
  requestId: string,
  maintenanceId: string,
  byUserId: string | null,
): Promise<{ request: MaintenanceRequest; copiedFiles: number }> {
  const before = await container.maintenanceRequests.getById(requestId);
  const request = await container.maintenanceRequests.linkMaintenance(requestId, maintenanceId, byUserId);
  if (before.maintenanceId === maintenanceId) return { request, copiedFiles: 0 };
  await prisma.maintenance.updateMany({
    where: { id: maintenanceId, mileage: null },
    data: { mileage: request.mileage },
  });
  const copiedFiles = await copyRequestFilesToMaintenance(requestId, maintenanceId).catch((error) => {
    console.warn(`[pedido de manutenção] cópia dos anexos para ${maintenanceId}: ${String((error as Error).message ?? error)}`);
    return 0;
  });
  return { request, copiedFiles };
}

/** A request id sent along a maintenance/debt create, checked before saving. */
export async function openRequestFor(
  requestId: string | null | undefined,
  vehicleId?: string,
): Promise<MaintenanceRequest | null> {
  if (!requestId) return null;
  const request = await container.maintenanceRequests.getById(requestId);
  if (request.status === "DISMISSED") {
    throw new ValidationError("O pedido de manutenção foi dispensado: reabra antes");
  }
  if (vehicleId && request.vehicleId !== vehicleId) {
    throw new ValidationError("O pedido de manutenção é de outro veículo");
  }
  return request;
}

/** Extra photos of the problem (best-effort: the request already stands). */
export async function attachPhotos(requestId: string, files: { name: string; type: string; arrayBuffer(): Promise<ArrayBuffer> }[], customerId: string | null): Promise<void> {
  if (!files.length) return;
  const categories = await container.documentCategories.listForOwner("MAINTENANCE_REQUEST");
  const category = categories.find((c) => c.slug === "foto") ?? null;
  for (const file of files.slice(0, 10)) {
    await container.documents
      .attach({
        ownerType: "MAINTENANCE_REQUEST",
        ownerId: requestId,
        categoryId: category?.id ?? null,
        filename: file.name,
        contentType: file.type,
        body: Buffer.from(await file.arrayBuffer()),
        uploadedByCustomerId: customerId,
      })
      .catch((error) => console.warn(`[pedido de manutenção] foto ${file.name}: ${String(error)}`));
  }
}
