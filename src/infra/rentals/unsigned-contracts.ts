import type { PrismaClient } from "@prisma/client";

export interface UnsignedRental {
  id: string;
  code: string;
  customerName: string;
  handoverAt: Date | null;
}

/**
 * Active rentals (vehicle already with the customer) that have NO signed
 * contract. Signed = a RENTAL Contract (generated here) SIGNED — or REVOKED,
 * which means a newer one replaced it, so there is one signed anyway — or a
 * contract that came signed from OUTSIDE the system: a rental document of a
 * "Contrato…" type that is not the PDF of any generated contract, signed by a
 * signature request (signedAt) or typed "…assinado" when uploaded by hand.
 * A standalone term generated here (Contract OTHER) never counts.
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
  const [contracts, docs] = await Promise.all([
    db.contract.findMany({
      where: { rentalId: { in: ids } },
      select: { rentalId: true, kind: true, status: true, documentId: true },
    }),
    db.document.findMany({
      where: {
        ownerType: "RENTAL",
        ownerId: { in: ids },
        category: { slug: { startsWith: "contrato" } },
      },
      select: { id: true, ownerId: true, signedAt: true, category: { select: { slug: true } } },
    }),
  ]);
  const signed = new Set(
    contracts
      .filter((c) => c.kind === "RENTAL" && (c.status === "SIGNED" || c.status === "REVOKED"))
      .map((c) => c.rentalId),
  );
  // PDFs of generated contracts are decided by their Contract above, not by type.
  const generated = new Set(contracts.map((c) => c.documentId).filter((id): id is string => Boolean(id)));
  for (const d of docs) {
    if (generated.has(d.id)) continue;
    if (d.signedAt || d.category?.slug.endsWith("-assinado")) signed.add(d.ownerId);
  }
  return rentals
    .filter((r) => !signed.has(r.id))
    .map((r) => ({ id: r.id, code: r.code, customerName: r.customer.name, handoverAt: r.handoverAt }));
}
