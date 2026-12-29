import { container } from "@/infra/container";

/**
 * The dashboard photo of a maintenance. The staff may register without it (and
 * without the km) since 29/12/2026; the customer still sends both when he
 * registers something he paid for (it leads to a refund).
 */
export const ODOMETER_SLUG = "painel-hodometro";

const MISSING_ODOMETER_PHOTO = "Envie a foto do painel (hodômetro)";

/** The uploaded photo must be an image (null = it is fine). */
export function odometerPhotoError(photo: { type: string } | null | undefined): string | null {
  if (!photo) return MISSING_ODOMETER_PHOTO;
  if (!photo.type.startsWith("image/")) return "A foto do painel precisa ser uma imagem";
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
