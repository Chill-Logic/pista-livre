import { Prisma } from "@prisma/client";

/**
 * The partial unique index `rentals_one_open_per_vehicle` (migration
 * 20261209120003): one SYSTEM rental per vehicle in an open status. The service
 * checks first (with the other rental's code); this is the guard when two
 * requests race past that check.
 */
export const ONE_OPEN_RENTAL_INDEX = "rentals_one_open_per_vehicle";

/** Whether a P2002 came from the one-open-rental-per-vehicle index. */
export function isOpenRentalConflict(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") return false;
  const target = (error.meta as { target?: unknown } | undefined)?.target;
  const text = Array.isArray(target) ? target.join(",") : String(target ?? "");
  return text.includes(ONE_OPEN_RENTAL_INDEX) || text.includes("vehicleId");
}
