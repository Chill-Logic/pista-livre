import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  checkContractText,
  contractText,
  emptyFieldsIssue,
  emptyTemplateFields,
  lowercaseNameWords,
  textSaysCustomerPaysOil,
  type ContractReviewFacts,
} from "./contract-review";

/**
 * As travas que nasceram dos contratos LOC-ELEDGQ6M (RG "[a preencher]",
 * assinaturas em dobro, óleo do cliente numa locação em que a empresa arca,
 * "miranda" minúsculo) e LOC-NBRH128Y ("Brasileiro(a), , ,").
 */

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

const BASE =
  "<p>2.1. O prazo da locação é de 07/12/2026 a 07/05/2029.</p>" +
  "<p>3.1. O valor da locação é de R$ 1.850,00 por mês, pago por PIX, com vencimento mensal.</p>" +
  "<p>3.2. multa de 2% sobre o aluguel vencido e juros de 1% ao mês.</p><p>4.1. A caução é de R$ 900,00.</p>";

const FACTS: ContractReviewFacts = {
  rate: 1850,
  ratePeriod: "MONTHLY",
  paymentMethod: "PIX",
  rentBillingTiming: "CYCLE_END",
  startDate: day("2026-12-07"),
  endDate: day("2029-05-07"),
  cautionTotal: 900,
  customerName: "Thiago Agostinho da Costa Victoria Miranda",
  vehicleLabel: "ABC1D23 · Yamaha Factor 150",
  maintenanceRule: "COMPANY",
  expectedSigners: 2,
};

const codes = (html: string, facts: Partial<ContractReviewFacts> = {}) =>
  checkContractText(contractText(html), { ...FACTS, ...facts }).map((i) => i.code);

const THIAGO_OIL =
  "<p>6.1. Manutenção ordinária a cargo da LOCADORA. A LOCADORA é responsável pelas manutenções preventivas. " +
  "A verificação do nível, a reposição e a troca do óleo do motor são de responsabilidade do LOCATÁRIO, conforme a cláusula 6.2.</p>" +
  "<p>6.2. O LOCATÁRIO deverá verificar diariamente o nível do óleo do motor e providenciar e custear a troca do óleo do motor a cada 1.000 km rodados.</p>";

const COMPANY_OIL =
  "<p>6.1. Por conta da LOCADORA (manutenção ordinária): manutenções preventivas — troca de óleo, pastilhas e fluidos de freio. " +
  "Quando o LOCATÁRIO adiantar esses custos com autorização, a LOCADORA reembolsa mediante nota.</p>" +
  "<p>6.2. Por conta do LOCATÁRIO (manutenção extraordinária): checagem diária de itens básicos (pneus e óleo) e conserto de danos.</p>";

const NBRH_OIL =
  "<p>6.2. Por conta do LOCATÁRIO e, conforme a cláusula 5.4, do CONDUTOR ADICIONAL (manutenção extraordinária e danos externos): " +
  "checagem diária de itens básicos (pneus e troca de óleo) e conserto de danos.</p>";

const SIGNATURES =
  "<p>_______________________________</p><p>LOCADORA: PISTA LIVRE LOCACOES LTDA</p><p>Rep. por: Leonardo</p>" +
  "<p>_______________________________</p><p>LOCATÁRIO: Thiago</p>";

describe("travas do contrato", () => {
  it("contrato certo segue limpo com as checagens novas", () => {
    assert.deepEqual(codes(BASE + COMPANY_OIL + SIGNATURES), []);
  });

  it("LOC-ELEDGQ6M: RG '[a preencher]' é texto provisório", () => {
    const html = BASE + "<p>LOCATÁRIO: Fulano, portador do RG nº [a preencher], inscrito no CPF</p>";
    assert.deepEqual(codes(html), ["placeholder"]);
  });

  it("outros provisórios: XXX, ???, 'a definir'", () => {
    assert.deepEqual(codes(BASE + "<p>Placa XXXX.</p>"), ["placeholder"]);
    assert.deepEqual(codes(BASE + "<p>Cor ???.</p>"), ["placeholder"]);
    assert.deepEqual(codes(BASE + "<p>Local a definir.</p>"), ["placeholder"]);
  });

  it("LOC-NBRH128Y: 'Brasileiro(a), , ,' é dado em branco", () => {
    const html = BASE + "<p>LOCATÁRIO: Felipe Ramos Cerqueira, Brasileiro(a), , , portador do RG nº 123</p>";
    assert.deepEqual(codes(html), ["empty_field"]);
    assert.deepEqual(codes(BASE + "<p>residente à Rua X, nº , Centro</p>"), ["empty_field"]);
  });

  it("LOC-ELEDGQ6M: assinaturas em dobro (no corpo e no bloco do sistema)", () => {
    assert.deepEqual(codes(BASE + COMPANY_OIL + SIGNATURES + SIGNATURES), ["signatures"]);
  });

  it("assinaturas de condutor adicional não contam como repetição", () => {
    const html = BASE + COMPANY_OIL + SIGNATURES + "<p>_______________________________</p><p>CONDUTOR: Clecio</p>";
    assert.deepEqual(codes(html, { expectedSigners: 3 }), []);
  });

  it("nome com palavra minúscula ('miranda'), partículas à parte", () => {
    assert.deepEqual(lowercaseNameWords("Thiago Agostinho da Costa Victoria miranda"), ["miranda"]);
    assert.deepEqual(lowercaseNameWords("Maria dos Santos e Silva"), []);
    assert.deepEqual(
      codes(BASE + COMPANY_OIL, { partyNames: ["Thiago Agostinho da Costa Victoria miranda"] }),
      ["name_case"],
    );
  });

  it("quem troca o óleo, pelo texto", () => {
    assert.equal(textSaysCustomerPaysOil(contractText(THIAGO_OIL)), true);
    assert.equal(textSaysCustomerPaysOil(contractText(NBRH_OIL)), true);
    assert.equal(textSaysCustomerPaysOil(contractText(COMPANY_OIL)), false);
    assert.equal(textSaysCustomerPaysOil("Nada sobre manutenção."), null);
  });

  it("LOC-ELEDGQ6M: óleo do cliente no texto, empresa arca na locação", () => {
    assert.deepEqual(codes(BASE + THIAGO_OIL), ["maintenance_rule"]);
    assert.deepEqual(codes(BASE + THIAGO_OIL, { maintenanceRule: "CUSTOMER_OIL" }), []);
  });

  it("cliente cuida do óleo, mas o texto põe na empresa (ou não diz)", () => {
    assert.deepEqual(codes(BASE + COMPANY_OIL, { maintenanceRule: "CUSTOMER_OIL" }), ["maintenance_rule"]);
    assert.deepEqual(codes(BASE, { maintenanceRule: "CUSTOMER_OIL" }), ["maintenance_rule"]);
  });
});

describe("campos obrigatórios vazios no modelo", () => {
  const labels = {
    field: (path: string) => ({ "customer.maritalStatus": "Estado civil", "customer.profession": "Profissão", "customer.rg": "RG" })[path] ?? path,
    item: (field: string) => ({ maritalStatus: "Estado civil", profession: "Profissão", rg: "RG" })[field] ?? field,
  };
  const template =
    "<p>{{customer.name}}, {{customer.nationality}}, {{customer.maritalStatus}}, {{customer.profession}}, RG {{customer.rg}}</p>" +
    "{{#each additionalDrivers.list}}<p>{{this.name}}, {{this.maritalStatus}}, {{this.profession}}{{#if this.rg}}, RG {{this.rg}}{{/if}}</p>{{/each}}";

  it("acusa o que sai em branco, por dono do cadastro (LOC-NBRH128Y)", () => {
    const fields = emptyTemplateFields(
      template,
      {
        customer: { name: "Felipe", nationality: "Brasileiro(a)", maritalStatus: "", profession: "", rg: "S2339" },
        additionalDrivers: { list: [{ name: "Clecio", maritalStatus: "", profession: "Motorista", rg: "" }] },
      },
      labels,
    );
    assert.deepEqual(fields, [
      { owner: "Cliente", label: "Estado civil" },
      { owner: "Cliente", label: "Profissão" },
      { owner: "Clecio", label: "Estado civil" },
    ]);
    assert.equal(
      emptyFieldsIssue(fields)?.message,
      "Faltam dados no cadastro, e o contrato sairia com campo em branco — Cliente: Estado civil, Profissão; Clecio: Estado civil.",
    );
  });

  it("campo guardado por {{#if}} não é acusado; tudo preenchido = nada", () => {
    const fields = emptyTemplateFields(
      template,
      {
        customer: { name: "A", nationality: "B", maritalStatus: "Casado(a)", profession: "Comerciante", rg: "1" },
        additionalDrivers: { list: [] },
      },
      labels,
    );
    assert.deepEqual(fields, []);
    assert.equal(emptyFieldsIssue(fields), null);
  });
});
