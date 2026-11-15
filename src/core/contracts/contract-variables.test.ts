import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { dueText, termClause } from "./contract-variables";

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe("contrato: período, vencimento e prazo seguem a locação", () => {
  it("vencimento conforme a periodicidade", () => {
    assert.equal(dueText({ ratePeriod: "MONTHLY", paymentWeekday: null }), "com vencimento mensal");
    assert.equal(dueText({ ratePeriod: "DAILY", paymentWeekday: 1 }), "com vencimento diário");
    assert.equal(dueText({ ratePeriod: "WEEKLY", paymentWeekday: null }), "com vencimento semanal");
    assert.match(dueText({ ratePeriod: "WEEKLY", paymentWeekday: 1 }), /^com vencimento semanal, toda segunda/);
    assert.match(dueText({ ratePeriod: "WEEKLY", paymentWeekday: 6 }), /^com vencimento semanal, todo sábado/);
  });

  it("prazo com data de fim diz de quando a quando; sem fim, mínimo de 30 dias", () => {
    assert.equal(
      termClause({ startDate: day("2026-11-15"), endDate: day("2029-03-15") }),
      "O prazo da locação é de 15/11/2026 a 15/03/2029.",
    );
    assert.match(termClause({ startDate: day("2026-11-15"), endDate: null }), /no mínimo 30 \(trinta\) dias/);
  });

  it("o texto-base não tem periodicidade escrita à mão (caso LOC-C59FGOHL: mensal saiu \"por semana\")", () => {
    const base = readFileSync(join(process.cwd(), "docs", "contracts", "locacao-veiculo.base.html"), "utf8");
    const valueClause = base.slice(base.indexOf("3.1."), base.indexOf("3.3."));
    assert.doesNotMatch(valueClause, /semana|semanal|mensal|por mês/);
    assert.match(valueClause, /\{\{rental\.ratePeriodText\}\}/);
    assert.match(valueClause, /\{\{rental\.dueText\}\}/);
    assert.match(base, /\{\{rental\.termClause\}\}/);
    assert.match(base, /Comarca de \{\{company\.city\}\}/);
  });
});
