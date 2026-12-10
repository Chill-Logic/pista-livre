import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fixedTermsView, maintenanceRuleLabel, netFixedPayout } from "./partner-fixed-terms";
import { simulatePartnerContract } from "./partner-simulation";

describe("netFixedPayout", () => {
  it("takes the company's fee off the cap (the Italo deal: 1.000 − 5% = 950)", () => {
    assert.equal(netFixedPayout(1000, 5), 950);
  });

  it("without a fee the net is the cap; without a payout, null", () => {
    assert.equal(netFixedPayout(1000, null), 1000);
    assert.equal(netFixedPayout(1000, 0), 1000);
    assert.equal(netFixedPayout(null, 5), null);
  });

  it("rounds to the cent", () => {
    assert.equal(netFixedPayout(999.99, 7.5), 924.99);
    assert.equal(netFixedPayout(333.33, 3), 323.33);
  });

  it("matches the simulation of one vehicle always rented", () => {
    const sim = simulatePartnerContract({
      type: "MANAGEMENT", shareBase: null, sharePercent: null, adminFeePercent: 5, adminFeeFixed: null,
      payoutMode: "FIXED", fixedPayout: 1000, maintenanceFeePercent: 0, maintenanceMode: "COST_SHARE",
      payoutFrequency: "MONTHLY",
      costs: { maintenance: "COMPANY", insurance: "COMPANY", tracker: "COMPANY", taxes: "COMPANY", fines: "RENTER" },
      vehicles: [{ count: 1, rate: 450, ratePeriod: "WEEKLY" }],
      occupancyPercent: 100,
      monthlyCosts: { maintenance: 0, insurance: 0, tracker: 0, taxes: 0, fines: 0 },
    });
    assert.equal(netFixedPayout(1000, 5), sim.partnerGross);
  });
});

describe("maintenanceRuleLabel", () => {
  it("says each rule with the % typed", () => {
    assert.equal(maintenanceRuleLabel("COST_SHARE", 10), "10% da conta da oficina do mês");
    assert.equal(maintenanceRuleLabel("COST_PLUS_FEE", 12.5), "A conta da oficina do mês + 12,5%");
  });

  it("0% (or no rule): the company pays the shop, or the cost alone", () => {
    assert.equal(maintenanceRuleLabel("COST_SHARE", 0), "A empresa paga a oficina");
    assert.equal(maintenanceRuleLabel(null, null), "A empresa paga a oficina");
    assert.equal(maintenanceRuleLabel("COST_PLUS_FEE", 0), "A conta da oficina do mês, pelo custo");
  });
});

describe("fixedTermsView", () => {
  it("only a fixed payout has a net and a maintenance rule", () => {
    assert.deepEqual(fixedTermsView({ payoutMode: "SHARE", fixedPayout: 1000, adminFeePercent: 5 }), {
      netFixedPayout: null,
      maintenanceRule: null,
    });
    assert.deepEqual(
      fixedTermsView({
        payoutMode: "FIXED", fixedPayout: 1000, adminFeePercent: 5, maintenanceMode: "COST_SHARE", maintenanceFeePercent: 10,
      }),
      { netFixedPayout: 950, maintenanceRule: "10% da conta da oficina do mês" },
    );
  });
});
