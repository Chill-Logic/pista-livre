import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { simulatePartnerContract, type PartnerSimulationInput } from "./partner-simulation";

const base: PartnerSimulationInput = {
  type: "INVESTMENT",
  shareBase: "REVENUE",
  sharePercent: 40,
  adminFeePercent: null,
  adminFeeFixed: null,
  payoutFrequency: "MONTHLY",
  costs: { maintenance: "PARTNER", insurance: "COMPANY", tracker: "COMPANY", taxes: "COMPANY", fines: "RENTER" },
  vehicles: [{ count: 2, rate: 1200, ratePeriod: "MONTHLY" }],
  occupancyPercent: 100,
  monthlyCosts: { maintenance: 100, insurance: 50, tracker: 30, taxes: 20, fines: 40 },
};

describe("simulatePartnerContract", () => {
  it("investment on revenue: % of what the renters paid, minus the partner's costs", () => {
    const s = simulatePartnerContract(base);
    assert.equal(s.revenue, 2400);
    assert.equal(s.costsByPayer.PARTNER, 200);
    assert.equal(s.costsByPayer.COMPANY, 200);
    assert.equal(s.costsByPayer.RENTER, 80);
    assert.equal(s.partnerGross, 960);
    assert.equal(s.partnerNet, 760);
    assert.equal(s.companyNet, 1240);
  });

  it("investment on profit: costs out first, then the division", () => {
    const s = simulatePartnerContract({
      ...base,
      shareBase: "PROFIT",
      costs: { ...base.costs, maintenance: "COMPANY" },
    });
    assert.equal(s.base, 2000);
    assert.equal(s.partnerNet, 800);
    assert.equal(s.companyNet, 1200);
  });

  it("management: the company keeps its fee and pays its costs", () => {
    const s = simulatePartnerContract({
      ...base,
      type: "MANAGEMENT",
      shareBase: null,
      sharePercent: null,
      adminFeePercent: 15,
      adminFeeFixed: 50,
    });
    assert.equal(s.adminFee, 460);
    assert.equal(s.partnerNet, 1740);
    assert.equal(s.companyNet, 260);
  });

  it("weekly rent and occupancy; weekly payouts split the month", () => {
    const s = simulatePartnerContract({
      ...base,
      vehicles: [{ count: 1, rate: 300, ratePeriod: "WEEKLY" }],
      occupancyPercent: 50,
      payoutFrequency: "WEEKLY",
      monthlyCosts: { maintenance: 0, insurance: 0, tracker: 0, taxes: 0, fines: 0 },
    });
    assert.equal(s.revenue, 650);
    assert.equal(s.partnerNet, 260);
    assert.equal(s.partnerPerPayout, 60);
  });
});

describe("simulatePartnerContract — repasse fixo (administração)", () => {
  // O caso do contrato do Italo: R$ 1.000/moto/mês, manutenção 10% do repasse,
  // seguro (R$ 120/mês) por conta do proprietário, manutenção real pela empresa.
  const fixed: PartnerSimulationInput = {
    ...base,
    type: "MANAGEMENT",
    shareBase: null,
    sharePercent: null,
    payoutMode: "FIXED",
    fixedPayout: 1000,
    maintenanceFeePercent: 10,
    costs: { maintenance: "COMPANY", insurance: "PARTNER", tracker: "COMPANY", taxes: "PARTNER", fines: "RENTER" },
    vehicles: [{ count: 2, rate: 450, ratePeriod: "WEEKLY" }],
    monthlyCosts: { maintenance: 80, insurance: 120, tracker: 30, taxes: 0, fines: 0 },
  };

  it("moto alugada o mês todo: repasse cheio menos manutenção (%) e seguro", () => {
    const s = simulatePartnerContract(fixed);
    assert.equal(s.revenue, 3900);
    assert.equal(s.partnerGross, 2000);
    assert.equal(s.maintenanceFee, 200);
    assert.equal(s.partnerNet, 2000 - 200 - 240);
    // A empresa fica com o que passa do repasse, mais a taxa, menos o que ela paga.
    assert.equal(s.adminFee, 3900 - 2000 + 200);
    assert.equal(s.companyNet, 2100 - (160 + 60));
  });

  it("moto parada metade do mês: repasse proporcional aos dias", () => {
    const s = simulatePartnerContract({ ...fixed, occupancyPercent: 50 });
    assert.equal(s.partnerGross, 1000);
    assert.equal(s.maintenanceFee, 100);
    assert.equal(s.partnerNet, 1000 - 100 - 240);
  });

  it("no modo percentual nada muda (taxa de manutenção zerada)", () => {
    const s = simulatePartnerContract({ ...fixed, payoutMode: "SHARE", adminFeePercent: 20 });
    assert.equal(s.maintenanceFee, 0);
    assert.equal(s.adminFee, 780);
  });
});
