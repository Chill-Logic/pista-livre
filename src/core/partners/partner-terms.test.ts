import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PartnerContract } from "./partner.entity";
import { sameTerms, termsSnapshot } from "./partner-terms";

const contract = (patch: Partial<PartnerContract> = {}): PartnerContract => ({
  id: "c1", code: "PAR-1", partnerId: "p1", type: "INVESTMENT", status: "DRAFT",
  contributionType: "ASSETS", contributionAmount: null, contributionDate: null,
  shareBase: "REVENUE", sharePercent: 50, adminFeePercent: null, adminFeeFixed: null,
  payoutMode: "SHARE", fixedPayout: null, maintenanceFeePercent: null, maintenanceMode: null, calculatorScenario: null,
  payoutFrequency: "MONTHLY", payoutDay: 10, payoutWeekday: null,
  costs: { maintenance: "PARTNER", insurance: "COMPANY", tracker: "COMPANY", taxes: "COMPANY", fines: "RENTER" },
  startDate: "2026-11-01", endDate: null, notes: null, documentId: null, documentGeneratedAt: null,
  acceptedVersionId: null, createdAt: new Date(),
  vehicles: [
    { id: "l2", contractId: "c1", vehicleId: "v2", acquisitionValue: 22000, offerWeekly: 450, offerMonthly: null, offerRate: 450, offerRatePeriod: "WEEKLY", joinedAt: "2026-11-01", leftAt: null },
    { id: "l1", contractId: "c1", vehicleId: "v1", acquisitionValue: 22000, offerWeekly: 450, offerMonthly: null, offerRate: 450, offerRatePeriod: "WEEKLY", joinedAt: "2026-11-01", leftAt: null },
  ],
  ...patch,
});

describe("partner terms", () => {
  it("the same deal is the same, whatever the vehicles' order", () => {
    const a = termsSnapshot(contract());
    const b = termsSnapshot(contract({ vehicles: [...contract().vehicles].reverse() }));
    assert.ok(sameTerms(a, JSON.parse(JSON.stringify(b))));
  });

  it("the frozen version still matches after the database reorders its keys", () => {
    const frozen = termsSnapshot(contract());
    const reordered = Object.fromEntries(Object.entries(JSON.parse(JSON.stringify(frozen))).reverse());
    (reordered as { costs: Record<string, string> }).costs = Object.fromEntries(
      Object.entries(frozen.costs).reverse(),
    );
    assert.ok(sameTerms(termsSnapshot(contract()), reordered));
  });

  it("situation and notes are not terms", () => {
    assert.ok(sameTerms(termsSnapshot(contract()), termsSnapshot(contract({ status: "ACTIVE", notes: "x" }))));
  });

  it("a changed percentage, payer or offered rent is a different deal", () => {
    const base = termsSnapshot(contract());
    assert.equal(sameTerms(base, termsSnapshot(contract({ sharePercent: 40 }))), false);
    assert.equal(
      sameTerms(base, termsSnapshot(contract({ costs: { ...contract().costs, maintenance: "COMPANY" } }))),
      false,
    );
    const v = contract().vehicles;
    assert.equal(sameTerms(base, termsSnapshot(contract({ vehicles: [{ ...v[0], offerRate: 480 }, v[1]] }))), false);
  });

  it("o modo percentual não entra no retrato (versões antigas continuam iguais)", () => {
    const snap = termsSnapshot(contract()) as Record<string, unknown>;
    assert.equal("payoutMode" in snap, false);
  });

  it("repasse fixo entra no retrato: mudar o valor pede nova proposta", () => {
    const fixed = contract({ type: "MANAGEMENT", payoutMode: "FIXED", fixedPayout: 1000, maintenanceFeePercent: 10 });
    assert.equal(sameTerms(termsSnapshot(fixed), termsSnapshot({ ...fixed, fixedPayout: 900 })), false);
  });
});
