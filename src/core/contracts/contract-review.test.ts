import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkContractText, contractSummary, contractText, type ContractReviewFacts } from "./contract-review";

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

const CLEITON: ContractReviewFacts = {
  rate: 1800,
  ratePeriod: "MONTHLY",
  paymentMethod: "BOLETO",
  rentBillingTiming: "CYCLE_END",
  startDate: day("2026-11-15"),
  endDate: day("2029-03-15"),
  cautionTotal: 900,
  customerName: "CLEITON TEIXEIRA DA SILVA",
  vehicleLabel: "VBU0F33 · Yamaha Factor 150",
};

const codes = (text: string, facts = CLEITON) => checkContractText(contractText(text), facts).map((i) => i.code);

describe("revisão do contrato antes de enviar", () => {
  it("pega o caso LOC-C59FGOHL: mensal escrito como semanal, sem a data de fim", () => {
    const html =
      "<p>2.1. O prazo é de no mínimo 30 (trinta) dias, renovando-se automaticamente.</p>" +
      "<p>3.1. O valor da locação é de R$ 1.800,00 por semana, pago por boleto, com vencimento semanal .</p>" +
      "<p>3.2. multa de 2% e juros de 1% ao mês.</p><p>4.1. A caução contratada é de R$ 900,00.</p>";
    assert.deepEqual(codes(html), ["period", "end_date"]);
  });

  it("contrato certo não acusa nada (juros \"ao mês\" em outra frase não confunde)", () => {
    const html =
      "<p>2.1. O prazo da locação é de 15/11/2026 a 15/03/2029.</p>" +
      "<p>3.1. O valor da locação é de R$ 1.800,00 por mês, pago por boleto, com vencimento mensal.</p>" +
      "<p>3.2. multa de 2% sobre o aluguel vencido e juros de 1% ao mês.</p><p>4.1. A caução é de R$ 900,00.</p>";
    assert.deepEqual(codes(html), []);
  });

  it("contrato com a multa antiga (10%) acusa que as cobranças usam 2%", () => {
    const html =
      "<p>2.1. O prazo da locação é de 15/11/2026 a 15/03/2029.</p>" +
      "<p>3.1. O valor da locação é de R$ 1.800,00 por mês, pago por boleto, com vencimento mensal.</p>" +
      "<p>3.2. multa de 10% sobre o aluguel vencido e juros de 1% ao mês.</p><p>4.1. A caução é de R$ 900,00.</p>";
    assert.deepEqual(codes(html), ["fine"]);
  });

  it("valor diferente, caução sumida, pagamento em branco e campo sem preencher", () => {
    const html = "<p>3.1. O valor é de R$ 1.600,00 por mês, pago por , com vencimento mensal. {{rental.x}}</p>";
    assert.deepEqual(codes(html), ["rate", "end_date", "caution", "payment_method", "unfilled"]);
  });

  it("semanal com parcelas de caução semanais não acusa período", () => {
    const facts = { ...CLEITON, rate: 450, ratePeriod: "WEEKLY" as const, endDate: null, cautionTotal: null };
    const html = "<p>3.1. O valor é de R$ 450,00 por semana, pago por pix, com vencimento semanal.</p>";
    assert.deepEqual(codes(html, facts), []);
  });

  it("condutor adicional que não aparece no texto bloqueia (rascunho congelado antes dele)", () => {
    const facts = {
      ...CLEITON, rate: 450, ratePeriod: "WEEKLY" as const, endDate: null, cautionTotal: null,
      additionalDriverNames: ["José Antônio Lima"],
    };
    const without = "<p>3.1. O valor é de R$ 450,00 por semana, pago por pix.</p>";
    assert.deepEqual(codes(without, facts), ["missing_driver"]);
    // Uppercase and without accents in the text still counts.
    const withIt = `${without}<p>Condutor adicional: JOSE ANTONIO  LIMA</p>`;
    assert.deepEqual(codes(withIt, facts), []);
  });

  it("o resumo fala o combinado da locação", () => {
    const summary = Object.fromEntries(contractSummary(CLEITON).map((i) => [i.label, i.value]));
    assert.equal(summary.Valor, "R$ 1.800,00 por mês");
    assert.equal(summary.Prazo, "15/11/2026 a 15/03/2029");
    assert.equal(summary["Caução"], "R$ 900,00");
  });
});
