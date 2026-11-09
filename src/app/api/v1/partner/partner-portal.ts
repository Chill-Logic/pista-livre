import { visibleSpan, type PartnerWindow } from "@/core/partners/partner-visibility";
import { NotFoundError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { vehicleBriefs } from "../partners/partner-admin";

/**
 * What app.parceiro may read, resolved ON THE SERVER for the partner behind the
 * Bearer: their non-draft contracts and the windows of their motorcycles
 * (partner-visibility). Everything else is out — another motorcycle, a rental
 * before the motorcycle joined, the customer's data beyond the name.
 */
export async function partnerScope(partnerId: string) {
  const contracts = (await container.partners.listContracts(partnerId)).filter((c) => c.status !== "DRAFT");
  const windows: PartnerWindow[] = contracts.flatMap((c) =>
    c.vehicles.map((v) => ({
      vehicleId: v.vehicleId,
      from: v.joinedAt,
      to: v.leftAt ?? (c.status === "ENDED" ? c.endDate : null),
    })),
  );
  const vehicles = await vehicleBriefs(windows.map((w) => w.vehicleId));
  return { contracts, windows, vehicles };
}

/** The motorcycle, if it was ever the partner's; 404 otherwise (no hint it exists). */
export function ownVehicle(scope: Awaited<ReturnType<typeof partnerScope>>, vehicleId: string) {
  const vehicle = scope.vehicles.get(vehicleId);
  if (!vehicle || !scope.windows.some((w) => w.vehicleId === vehicleId)) throw new NotFoundError("Vehicle", vehicleId);
  return vehicle;
}

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** Rentals of the motorcycle that overlap its windows, cut to what the partner may see. */
export async function visibleRentals(windows: readonly PartnerWindow[], vehicleIds: string[]) {
  const rows = await prisma.rental.findMany({
    where: { vehicleId: { in: vehicleIds } },
    select: {
      id: true,
      code: true,
      status: true,
      vehicleId: true,
      startDate: true,
      endDate: true,
      terminatedAt: true,
      rate: true,
      ratePeriod: true,
      customer: { select: { name: true } },
    },
    orderBy: { startDate: "desc" },
  });
  return rows.flatMap((r) => {
    const end = day(r.terminatedAt) ?? day(r.endDate);
    const span = visibleSpan(windows, r.vehicleId, day(r.startDate) as string, r.status === "ACTIVE" ? null : end);
    if (!span) return [];
    return [
      {
        id: r.id,
        code: r.code,
        status: r.status,
        vehicleId: r.vehicleId,
        customerName: r.customer.name,
        startDate: day(r.startDate),
        endDate: end,
        visibleFrom: span.from,
        visibleTo: span.to,
        rate: r.rate.toNumber(),
        ratePeriod: r.ratePeriod,
      },
    ];
  });
}
