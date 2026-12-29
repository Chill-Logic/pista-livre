import { container } from "@/infra/container";

/**
 * The dashboard photo of a maintenance. The km and the photo are
 * optional everywhere since 29/12/2026 (the owner's call: "não vai ser
 * obrigatório nunca"); what comes must be valid.
 */
export const ODOMETER_SLUG = "painel-hodometro";

/** A photo that came must be an image (null = it is fine). */
export function odometerPhotoError(photo: { type: string } | null | undefined): string | null {
  if (photo && !photo.type.startsWith("image/")) return "A foto do painel precisa ser uma imagem";
  return null;
}

/**
 * Files the photo of a maintenance just created. If storing fails the
 * maintenance is undone, so the person tries again whole.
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
