import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";

/**
 * Every NEW maintenance carries the dashboard km and its photo (owner's call,
 * 01/12/2026). The km is checked by the core schema; the photo lives in the
 * documents (polymorphic), so each entry point checks it here.
 */
export const ODOMETER_SLUG = "painel-hodometro";

export const MISSING_ODOMETER_PHOTO = "Envie a foto do painel (hodômetro)";

/** The uploaded photo must be an image (null = it is fine). */
export function odometerPhotoError(photo: { type: string } | null | undefined): string | null {
  if (!photo) return MISSING_ODOMETER_PHOTO;
  if (!photo.type.startsWith("image/")) return "A foto do painel precisa ser uma imagem";
  return null;
}

/** Has a file under "Painel/Hodômetro" (e.g. the refund request or the maintenance request). */
export async function hasOdometerPhoto(
  ownerType: "REIMBURSEMENT" | "MAINTENANCE_REQUEST" | "MAINTENANCE",
  ownerId: string,
): Promise<boolean> {
  const count = await prisma.document.count({
    where: { ownerType, ownerId, category: { slug: ODOMETER_SLUG } },
  });
  return count > 0;
}

/**
 * Files the photo of a maintenance just created. Without it the maintenance
 * doesn't stand: if storing fails, the maintenance is undone.
 */
export async function attachMaintenanceOdometer(
  maintenanceId: string,
  photo: { filename: string; contentType: string; body: Buffer },
  uploadedByCustomerId: string | null,
): Promise<void> {
  const categories = await container.documentCategories.listForOwner("MAINTENANCE");
  const category = categories.find((c) => c.slug === ODOMETER_SLUG) ?? null;
  try {
    await container.documents.attach({
      ownerType: "MAINTENANCE",
      ownerId: maintenanceId,
      categoryId: category?.id ?? null,
      filename: photo.filename || "painel.jpg",
      contentType: photo.contentType,
      body: photo.body,
      uploadedByCustomerId,
    });
  } catch (error) {
    await container.maintenances.delete(maintenanceId).catch(() => undefined);
    throw error;
  }
}

/** For entry points without a file of their own: say where the photo must come from. */
export function requireOdometerFrom(hasPhoto: boolean, where: string): void {
  if (!hasPhoto) {
    throw new ValidationError(`${MISSING_ODOMETER_PHOTO}: ${where}`, { odometerPhoto: MISSING_ODOMETER_PHOTO });
  }
}
