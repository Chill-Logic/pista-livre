import { handoverWarning } from "@/core/rentals/handover-warning";
import type { Rental } from "@/core/rentals/rental.entity";
import { prisma } from "@/infra/db/prisma";

/**
 * The contract signature and the "vehicle left before the signature" warning
 * of a rental (detail screen and handover answer). The signature is the
 * earliest signed contract of the rental; null = none signed yet.
 */
export async function rentalSignatureFields(rental: Pick<Rental, "id" | "status" | "source" | "handoverAt">) {
  const signed = await prisma.contract.findFirst({
    where: { rentalId: rental.id, signedAt: { not: null } },
    orderBy: { signedAt: "asc" },
    select: { signedAt: true },
  });
  const signedAt = signed?.signedAt ?? null;
  return {
    contractSignedAt: signedAt,
    handoverWarning: handoverWarning({ status: rental.status, source: rental.source, handoverAt: rental.handoverAt, signedAt }),
  };
}
