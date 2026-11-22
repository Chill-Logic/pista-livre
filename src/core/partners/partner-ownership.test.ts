import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PartnerContract } from "./partner.entity";
import { partnerContractBody, type PartnerContractDocVars, type PartnerContractVehicleDoc } from "./partner-contract-template";
import { ownershipMismatch } from "./partner.service";

const management = { type: "MANAGEMENT" as const, partnerId: "p1" };
const investment = { type: "INVESTMENT" as const, partnerId: "p1" };

describe("titular e proprietário do veículo no contrato de parceiro", () => {
  it("administração aceita o documento no nome do parceiro ou da empresa (22/11)", () => {
    assert.equal(ownershipMismatch(management, "p1", "p1"), null);
    assert.equal(ownershipMismatch(management, "p1", null), null);
  });

  it("administração recusa o documento no nome de outro parceiro", () => {
    assert.match(ownershipMismatch(management, "p1", "p2") ?? "", /nome do parceiro ou da empresa/);
  });

  it("o proprietário é sempre o parceiro do contrato; o investimento segue com o documento na empresa", () => {
    assert.match(ownershipMismatch(management, "p2", null) ?? "", /proprietário precisa ser este parceiro/);
    assert.equal(ownershipMismatch(investment, "p1", null), null);
    assert.match(ownershipMismatch(investment, "p1", "p1") ?? "", /nome da empresa/);
  });
});

describe("texto da administração conforme o titular", () => {
  const vehicle = (plate: string, titledToCompany: boolean): PartnerContractVehicleDoc => ({
    brandModel: "Honda CG", year: 2025, color: null, plate, chassis: "X", renavam: "Y",
    acquisitionValue: null, offerRate: 450, offerRatePeriod: "WEEKLY", joinedAt: "2026-11-01", titledToCompany,
  });
  const vars = (vehicles: PartnerContractVehicleDoc[]): PartnerContractDocVars => ({
    company: { legalName: "Pista Livre", cnpj: "00", address: "Rua", zip: "0", representative: "Rep", city: "Niterói" } as PartnerContractDocVars["company"],
    partner: { id: "p1", name: "Dono", documentType: "CPF", document: "12345678901", email: "d@x" } as PartnerContractDocVars["partner"],
    contract: {
      code: "PAR-X", type: "MANAGEMENT", payoutMode: "SHARE", adminFeePercent: 20, adminFeeFixed: null,
      payoutFrequency: "MONTHLY", payoutDay: 10, startDate: "2026-11-01", endDate: null,
      costs: { maintenance: "COMPANY", insurance: "COMPANY", tracker: "COMPANY", taxes: "PARTNER", fines: "RENTER" },
    } as PartnerContract,
    vehicles,
  });

  it("no nome do parceiro: como antes", () => {
    const html = partnerContractBody(vars([vehicle("ABC1D23", false)]));
    assert.match(html, /de sua propriedade e registrados em seu nome:/);
    assert.doesNotMatch(html, /transferindo para o nome dele/);
  });

  it("no nome da empresa: diz isso e transfere para o dono na rescisão", () => {
    const html = partnerContractBody(vars([vehicle("ABC1D23", true)]));
    assert.match(html, /registrados em nome da ADMINISTRADORA:/);
    assert.match(html, /transferindo para o nome dele os que estiverem registrados em nome da ADMINISTRADORA/);
  });

  it("misturado: cada veículo diz em nome de quem está", () => {
    const html = partnerContractBody(vars([vehicle("ABC1D23", false), vehicle("ABC1D24", true)]));
    assert.match(html, /conforme indicado em cada um/);
    assert.match(html, /ABC-1D24[^<]*registrado em nome da ADMINISTRADORA/);
    assert.doesNotMatch(html, /ABC-1D23[^<]*registrado em nome da ADMINISTRADORA/);
  });
});
