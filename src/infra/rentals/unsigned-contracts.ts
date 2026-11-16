import type { PrismaClient } from "@prisma/client";

export interface UnsignedRental {
  id: string;
  code: string;
  customerName: string;
  handoverAt: Date | null;
}

/**
 * Active rentals (vehicle already with the customer) that have NO signed
 * contract: no Contract SIGNED and no rental document of a "Contrato…" type
 * that is signed (Clicksign) or typed "...assinado" (uploaded by hand).
 * Retroactive rentals (MANUAL) are left out — their contract lives outside.
 * Feeds the daily digest, the "Hoje" panel and the flag on the rentals list.
 */
export async function activeRentalsWithoutSignedContract(
  db: PrismaClient,
  onlyIds?: string[],
): Promise<UnsignedRental[]> {
  const rentals = await db.rental.findMany({
    where: {
      status: "ACTIVE",
      source: "SYSTEM",
      ...(onlyIds ? { id: { in: onlyIds } } : {}),
    },
    select: { id: true, code: true, handoverAt: true, customer: { select: { name: true } } },
    orderBy: { startDate: "asc" },
  });
  if (!rentals.length) return [];
  const ids = rentals.map((r) => r.id);
  const [signedContracts, docs] = await Promise.all([
    db.contract.findMany({
      where: { rentalId: { in: ids }, status: "SIGNED" },
      select: { rentalId: true },
    }),
    db.document.findMany({
      where: {
        ownerType: "RENTAL",
        ownerId: { in: ids },
        category: { slug: { startsWith: "contrato" } },
      },
      select: { ownerId: true, signedAt: true, category: { select: { slug: true } } },
    }),
  ]);
  const signed = new Set(signedContracts.map((c) => c.rentalId));
  for (const d of docs) {
    if (d.signedAt || d.category?.slug.endsWith("-assinado")) signed.add(d.ownerId);
  }
  return rentals
    .filter((r) => !signed.has(r.id))
    .map((r) => ({ id: r.id, code: r.code, customerName: r.customer.name, handoverAt: r.handoverAt }));
}
