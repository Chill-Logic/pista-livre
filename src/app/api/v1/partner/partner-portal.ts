import { fixedTermsView } from "@/core/partners/partner-fixed-terms";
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
export async function partnerScope(partnerId: string, preview = false) {
  // Preview ("Ver como o parceiro", admin): drafts show too, to validate before signing.
  const contracts = (await container.partners.listContracts(partnerId)).filter((c) => preview || c.status !== "DRAFT");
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

/**
 * Draft contracts with a version sent to the partner (the latest one that is
 * not withdrawn): what app.parceiro shows to accept or refuse. Withdrawn-only
 * drafts don't show; active and ended contracts are on the home already.
 */
export async function partnerProposals(partnerId: string) {
  const drafts = (await container.partners.listContracts(partnerId)).filter((c) => c.status === "DRAFT");
  const withVersions = await Promise.all(
    drafts.map(async (c) => ({
      contract: c,
      version: (await container.partnerProposals.list(c.id)).find((v) => v.status !== "WITHDRAWN") ?? null,
    })),
  );
  const shown = withVersions.filter((x) => x.version);
  const vehicles = await vehicleBriefs(shown.flatMap((x) => x.contract.vehicles.map((v) => v.vehicleId)));
  return shown.map(({ contract: c, version }) => ({
    contractId: c.id,
    code: c.code,
    type: c.type,
    contributionType: c.contributionType,
    contributionAmount: c.contributionAmount,
    contributionDate: c.contributionDate,
    shareBase: c.shareBase,
    sharePercent: c.sharePercent,
    adminFeePercent: c.adminFeePercent,
    adminFeeFixed: c.adminFeeFixed,
    payoutMode: c.payoutMode,
    fixedPayout: c.fixedPayout,
    maintenanceFeePercent: c.maintenanceFeePercent,
    maintenanceMode: c.maintenanceMode,
    ...fixedTermsView(c),
    payoutFrequency: c.payoutFrequency,
    payoutDay: c.payoutDay,
    payoutWeekday: c.payoutWeekday,
    costs: c.costs,
    startDate: c.startDate,
    endDate: c.endDate,
    vehicles: c.vehicles
      .filter((v) => !v.leftAt)
      .map((v) => ({
        vehicleId: v.vehicleId,
        plate: vehicles.get(v.vehicleId)?.plate ?? null,
        label: vehicles.get(v.vehicleId)?.label ?? null,
        acquisitionValue: v.acquisitionValue,
        offerRate: v.offerRate,
        offerRatePeriod: v.offerRatePeriod,
        offerWeekly: v.offerWeekly,
        offerMonthly: v.offerMonthly,
        joinedAt: v.joinedAt,
      })),
    version: version && {
      id: version.id,
      number: version.number,
      status: version.status,
      createdAt: version.createdAt,
      decidedAt: version.decidedAt,
      decisionNote: version.decisionNote,
      // The other documents that go with this version (each PDF at …/document?anexo=<index>).
      attachments: version.attachments.map((a, index) => ({ index, kind: a.kind, title: a.title })),
    },
  }));
}

/** The rental's visible window, if it touched the partner's vehicle in their contract (else 404). */
export async function partnerRentalWindow(partnerId: string, rentalId: string, preview = false) {
  const scope = await partnerScope(partnerId, preview);
  const rental = (await visibleRentals(scope.windows, [...scope.vehicles.keys()])).find((r) => r.id === rentalId);
  if (!rental) throw new NotFoundError("Rental", rentalId);
  return { from: rental.visibleFrom, to: rental.visibleTo };
}
