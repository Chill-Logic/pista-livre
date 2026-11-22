import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PartnerContract } from "./partner.entity";
import { partnerVehicleSchema } from "./partner.dto";
import { partnerContractBody, type PartnerContractDocVars } from "./partner-contract-template";
import { termsSnapshot } from "./partner-terms";

const base = { vehicleId: "v1", joinedAt: "2026-11-13" };
const parse = (input: Record<string, unknown>) => partnerVehicleSchema.safeParse({ ...base, ...input });

describe("valor oferecido por recorrência (semanal e/ou mensal, sem diária)", () => {
  it("os dois: guarda os dois e o par antigo espelha o mensal", () => {
    const r = parse({ offerWeekly: 450, offerMonthly: 1800 });
    assert.ok(r.success);
    assert.deepEqual(
      [r.data.offerWeekly, r.data.offerMonthly, r.data.offerRate, r.data.offerRatePeriod],
      [450, 1800, 1800, "MONTHLY"],
    );
  });

  it("só o semanal, ou o par antigo semanal, dão o mesmo", () => {
    const a = parse({ offerWeekly: 450 });
    const b = parse({ offerRate: 450, offerRatePeriod: "WEEKLY" });
    assert.ok(a.success && b.success);
    assert.deepEqual([a.data.offerWeekly, a.data.offerMonthly, a.data.offerRate, a.data.offerRatePeriod], [450, null, 450, "WEEKLY"]);
    assert.deepEqual([b.data.offerWeekly, b.data.offerMonthly, b.data.offerRate, b.data.offerRatePeriod], [450, null, 450, "WEEKLY"]);
  });

  it("diária ou nenhum valor: recusa", () => {
    assert.equal(parse({ offerRate: 70, offerRatePeriod: "DAILY" }).success, false);
    assert.equal(parse({}).success, false);
  });
});

describe("retrato dos termos e texto", () => {
  const contract = (vehicle: Partial<PartnerContract["vehicles"][number]>) =>
    ({
      type: "MANAGEMENT", contributionType: null, contributionAmount: null, contributionDate: null, shareBase: null,
      sharePercent: null, adminFeePercent: 20, adminFeeFixed: null, payoutMode: "SHARE", payoutFrequency: "MONTHLY",
      payoutDay: 10, payoutWeekday: null, startDate: "2026-11-01", endDate: null, code: "PAR-X",
      costs: { maintenance: "COMPANY", insurance: "COMPANY", tracker: "COMPANY", taxes: "PARTNER", fines: "RENTER" },
      vehicles: [{ id: "l1", contractId: "c1", vehicleId: "v1", acquisitionValue: null, joinedAt: "2026-11-01", leftAt: null,
        offerWeekly: 450, offerMonthly: null, offerRate: 450, offerRatePeriod: "WEEKLY", ...vehicle }],
    }) as PartnerContract;

  it("um valor só: o retrato é o de antes (versões já aceitas continuam batendo)", () => {
    const v = termsSnapshot(contract({})).vehicles[0];
    assert.deepEqual(Object.keys(v).sort(), ["acquisitionValue", "joinedAt", "offerRate", "offerRatePeriod", "vehicleId"]);
  });

  it("os dois valores entram no retrato", () => {
    const v = termsSnapshot(contract({ offerMonthly: 1800, offerRate: 1800, offerRatePeriod: "MONTHLY" })).vehicles[0];
    assert.equal((v as { offerMonthly?: number }).offerMonthly, 1800);
  });

  it("o texto lista os dois valores e diz que são reajustáveis em qualquer recorrência", () => {
    const vars: PartnerContractDocVars = {
      company: { legalName: "PL", cnpj: "0", address: "R", zip: "0", representative: "Rep", city: "Niterói" } as PartnerContractDocVars["company"],
      partner: { id: "p1", name: "Dono", documentType: "CPF", document: "12345678901", email: "d@x" } as PartnerContractDocVars["partner"],
      contract: contract({}),
      vehicles: [{ brandModel: "Yamaha Factor", year: 2025, color: null, plate: "VCN0E81", chassis: "X", renavam: "Y",
        acquisitionValue: null, offerRate: 1800, offerRatePeriod: "MONTHLY", offerWeekly: 450, offerMonthly: 1800, joinedAt: "2026-11-13" }],
    };
    const html = partnerContractBody(vars);
    assert.match(html, /locação oferecida a R\$\s450,00 por semana ou R\$\s1\.800,00 por mês/);
    assert.match(html, /reajustados pela ADMINISTRADORA às condições de mercado, qualquer que seja a recorrência/);
  });

  it("no investimento o parceiro é PARCEIRO, não INVESTIDOR", () => {
    const html = partnerContractBody({
      company: { legalName: "PL", cnpj: "0", address: "R", zip: "0", representative: "Rep", city: "Niterói" } as PartnerContractDocVars["company"],
      partner: { id: "p1", name: "Italo", documentType: "CPF", document: "12345678901", email: "i@x" } as PartnerContractDocVars["partner"],
      contract: { ...contract({}), type: "INVESTMENT", contributionType: "ASSETS", shareBase: "REVENUE", sharePercent: 40 } as PartnerContract,
      vehicles: [],
    });
    assert.doesNotMatch(html, /INVESTIDOR/);
    assert.match(html, /<strong>PARCEIRO:<\/strong>/);
  });
});
