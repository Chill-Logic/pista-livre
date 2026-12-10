import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { fixedTermsView } from "@/core/partners/partner-fixed-terms";
import { apiRoute, preflight, requireBearerPartner } from "@/lib/api-v1";
import { partnerProposals, partnerScope, visibleRentals } from "./partner-portal";

export const OPTIONS = preflight;

/**
 * GET /api/v1/partner → {proposals[{contractId, code, type, …terms, costs,
 * vehicles[{vehicleId, plate, label, acquisitionValue, offerRate,
 * offerRatePeriod, joinedAt}], version{id, number, status, createdAt,
 * decidedAt, decisionNote}}] (draft contracts the company sent to the partner:
 * the latest version, to accept or refuse), partner{name, tradeName, documentType, email, phone,
 * pixKey}, contracts[{id, code, type, status, contributionType,
 * contributionAmount, contributionDate, shareBase, sharePercent,
 * adminFeePercent, adminFeeFixed, payoutMode, fixedPayout, maintenanceFeePercent,
 * maintenanceMode, netFixedPayout (FIXED: the cap minus the company's fee, else
 * null), maintenanceRule (FIXED: the rule in words, else null), payoutFrequency, payoutDay, payoutWeekday,
 * costs{maintenance, insurance, tracker, taxes, fines: COMPANY|PARTNER|RENTER},
 * startDate, endDate, hasDocument, vehicles[{vehicleId, plate, label, status,
 * acquisitionValue, offerRate, offerRatePeriod, joinedAt, leftAt,
 * currentRental{id, code, customerName, visibleFrom} | null}]}]}. The home of
 * app.parceiro: drafts never show; only the partner's own motorcycles.
 */
export const GET = apiRoute(async (req) => {
  const session = await requireBearerPartner(req);
  const [partner, scope] = await Promise.all([
    container.partners.getById(session.id),
    partnerScope(session.id, session.preview),
  ]);
  const rentals = await visibleRentals(scope.windows, [...scope.vehicles.keys()]);
  const proposals = await partnerProposals(session.id);
  return NextResponse.json({
    // "Ver como o parceiro" (admin, read only): the webapp shows a banner.
    viewAs: session.viewedBy ? { readOnly: true, includesDrafts: true } : null,
    proposals,
    partner: {
      name: partner.name,
      tradeName: partner.tradeName,
      documentType: partner.documentType,
      email: partner.email,
      phone: partner.phone,
      pixKey: partner.pixKey,
    },
    contracts: scope.contracts.map((c) => ({
      id: c.id,
      code: c.code,
      type: c.type,
      status: c.status,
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
      /** GET /partner/contracts/:id/document downloads it. */
      hasDocument: c.documentId !== null,
      vehicles: c.vehicles.map((v) => {
        const brief = scope.vehicles.get(v.vehicleId);
        const open = !v.leftAt && (c.status === "ACTIVE" || (session.preview && c.status === "DRAFT"));
        const current = open
          ? rentals.find((r) => r.vehicleId === v.vehicleId && r.status === "ACTIVE" && r.visibleTo === null)
          : undefined;
        return {
          vehicleId: v.vehicleId,
          plate: brief?.plate ?? null,
          label: brief?.label ?? null,
          status: open ? (brief?.status ?? null) : null,
          acquisitionValue: v.acquisitionValue,
          offerRate: v.offerRate,
          offerRatePeriod: v.offerRatePeriod,
          offerWeekly: v.offerWeekly,
          offerMonthly: v.offerMonthly,
          joinedAt: v.joinedAt,
          leftAt: v.leftAt,
          currentRental: current
            ? { id: current.id, code: current.code, customerName: current.customerName, visibleFrom: current.visibleFrom }
            : null,
        };
      }),
    })),
  });
});
