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
  // O caso do contrato do Italo: R$ 1.000/moto/mês (teto, proporcional aos dias),
  // seguro descontado inteiro, manutenção real da oficina cobrada por uma das
  // duas regras (a Karina quer simular as duas), IPVA pago direto pelo dono.
  const fixed: PartnerSimulationInput = {
    ...base,
    type: "MANAGEMENT",
    shareBase: null,
    sharePercent: null,
    payoutMode: "FIXED",
    fixedPayout: 1000,
    maintenanceFeePercent: 10,
    maintenanceMode: "COST_SHARE",
    costs: { maintenance: "COMPANY", insurance: "PARTNER", tracker: "COMPANY", taxes: "PARTNER", fines: "RENTER" },
    vehicles: [{ count: 1, rate: 450, ratePeriod: "WEEKLY" }],
    monthlyCosts: { maintenance: 300, insurance: 140, tracker: 30, taxes: 50, fines: 0 },
  };

  it("parte do custo: o dono paga 10% dos R$ 300 de oficina, a empresa o resto", () => {
    const s = simulatePartnerContract(fixed);
    assert.equal(s.partnerGross, 1000);
    assert.equal(s.maintenanceCost, 300);
    assert.equal(s.maintenanceFee, 30);
    // IPVA (pago direto pelo dono) não sai do repasse.
    assert.equal(s.partnerNet, 1000 - 30 - 140);
    assert.equal(s.carryOver, 0);
    // A empresa: aluguel − oficina − seguro e rastreador que ela paga − repasse.
    assert.equal(s.companyNet, 1950 - 300 - (140 + 30) - 830);
  });

  it("custo + taxa: o dono paga os R$ 300 mais 10%", () => {
    const s = simulatePartnerContract({ ...fixed, maintenanceMode: "COST_PLUS_FEE" });
    assert.equal(s.maintenanceFee, 330);
    assert.equal(s.partnerNet, 1000 - 330 - 140);
    assert.equal(s.companyNet, 1950 - 300 - 170 - 530);
  });

  it("mês sem oficina: só o seguro sai do teto", () => {
    const s = simulatePartnerContract({ ...fixed, monthlyCosts: { ...fixed.monthlyCosts, maintenance: 0 } });
    assert.equal(s.maintenanceFee, 0);
    assert.equal(s.partnerNet, 860);
  });

  it("moto parada metade do mês: o teto cai pela metade, o seguro não", () => {
    const s = simulatePartnerContract({ ...fixed, occupancyPercent: 50 });
    assert.equal(s.partnerGross, 500);
    assert.equal(s.partnerNet, 500 - 30 - 140);
  });

  it("descontos maiores que o repasse: paga 0 e o resto fica para o próximo", () => {
    const s = simulatePartnerContract({ ...fixed, occupancyPercent: 0, monthlyCosts: { ...fixed.monthlyCosts, maintenance: 0 } });
    assert.equal(s.partnerNet, 0);
    assert.equal(s.carryOver, 140);
  });

  it("no modo percentual nada muda (sem regra de manutenção)", () => {
    const s = simulatePartnerContract({ ...fixed, payoutMode: "SHARE", adminFeePercent: 20 });
    assert.equal(s.maintenanceFee, 0);
    assert.equal(s.carryOver, 0);
    assert.equal(s.adminFee, 390);
  });
});

describe("repasse fixo no investimento em bens (contrato do Italo, 22/11)", () => {
  const italo: PartnerSimulationInput = {
    ...base,
    shareBase: null,
    sharePercent: null,
    payoutMode: "FIXED",
    fixedPayout: 1000,
    adminFeePercent: 5,
    maintenanceFeePercent: 0,
    costs: { maintenance: "COMPANY", insurance: "COMPANY", tracker: "COMPANY", taxes: "PARTNER", fines: "RENTER" },
    vehicles: [{ count: 4, rate: 1800, ratePeriod: "MONTHLY" }],
    monthlyCosts: { maintenance: 198, insurance: 173, tracker: 65, taxes: 0, fines: 0 },
  };

  it("R$ 1.000 por moto menos 5% da empresa = R$ 950; a Pista Livre paga seguro, rastreador e oficina", () => {
    const s = simulatePartnerContract(italo);
    assert.equal(s.payoutFee, 200);
    assert.equal(s.partnerGross, 3800);
    assert.equal(s.partnerNet, 3800);
    assert.equal(s.adminFee, 7200 - 3800);
    // 7.200 − oficina 792 − seguro/rastreador 952 − repasse 3.800
    assert.equal(s.companyNet, 1656);
  });

  it("moto parada metade do mês: o repasse e a taxa caem na mesma proporção", () => {
    const s = simulatePartnerContract({ ...italo, occupancyPercent: 50 });
    assert.equal(s.payoutFee, 100);
    assert.equal(s.partnerNet, 1900);
  });
});
