import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  changedParagraphs,
  parseAiFindings,
  unresolvedFindings,
  validDismissals,
} from "./contract-ai-review";

const TEXT = [
  "3.1. O valor da locação é de R$ 1.800,00 (mil e quinhentos reais) por mês.",
  "6.2. O LOCATÁRIO deverá custear a troca do óleo do motor.",
  "10.6. Em caso de atraso, o LOCATÁRIO perde a caução e todos os valores pagos.",
].join("\n");

const answer = (findings: unknown[]) => `Segue:\n\`\`\`json\n${JSON.stringify({ findings })}\n\`\`\``;

describe("revisão por IA: o que se aproveita da resposta", () => {
  it("aceita achado com trecho que existe (ignorando espaço/caixa) e descarta trecho inventado", () => {
    const found = parseAiFindings(
      answer([
        { kind: "coherence", severity: "high", quote: "R$ 1.800,00  (MIL e quinhentos reais)", problem: "Extenso diferente do número" },
        { kind: "coherence", severity: "high", quote: "multa de 50%", problem: "Inventado" },
      ]),
      TEXT,
      [],
    );
    assert.equal(found?.length, 1);
    assert.equal(found?.[0].problem, "Extenso diferente do número");
  });

  it("achado jurídico só vale em trecho alterado do modelo", () => {
    const legal = {
      kind: "legal",
      severity: "high",
      quote: "o LOCATÁRIO perde a caução e todos os valores pagos",
      problem: "Perda de todos os valores pagos é abusiva (CDC art. 51)",
    };
    assert.equal(parseAiFindings(answer([legal]), TEXT, [])?.length, 0);
    const changed = ["10.6. Em caso de atraso, o LOCATÁRIO perde a caução e todos os valores pagos."];
    assert.equal(parseAiFindings(answer([legal]), TEXT, changed)?.length, 1);
  });

  it("severidade desconhecida vira alta; resposta ilegível vira null; id estável", () => {
    const item = { kind: "coherence", severity: "??", quote: "troca do óleo do motor", problem: "x" };
    const a = parseAiFindings(answer([item, item]), TEXT, []);
    const b = parseAiFindings(answer([{ ...item, problem: "outra redação" }]), TEXT, []);
    assert.equal(a?.length, 1);
    assert.equal(a?.[0].severity, "high");
    assert.equal(a?.[0].id, b?.[0].id);
    assert.equal(parseAiFindings("não consegui", TEXT, []), null);
  });
});

describe("revisão por IA: o que bloqueia", () => {
  const findings = parseAiFindings(
    answer([
      { kind: "coherence", severity: "high", quote: "mil e quinhentos reais", problem: "Extenso" },
      { kind: "coherence", severity: "low", quote: "troca do óleo do motor", problem: "Detalhar o intervalo" },
    ]),
    TEXT,
    [],
  )!;

  it("alto sem justificativa bloqueia; baixo nunca bloqueia", () => {
    assert.deepEqual(unresolvedFindings(findings, []).map((f) => f.problem), ["Extenso"]);
  });

  it("justificativa curta ou de outro achado não conta; a de verdade libera", () => {
    const high = findings[0].id;
    assert.equal(unresolvedFindings(findings, [{ findingId: high, reason: "ok" }]).length, 1);
    assert.equal(unresolvedFindings(findings, [{ findingId: "outro", reason: "justificativa longa o bastante" }]).length, 1);
    assert.equal(
      unresolvedFindings(findings, [{ findingId: high, reason: "O cliente pediu o extenso assim, conferido." }]).length,
      0,
    );
    assert.equal(validDismissals(findings, [{ findingId: high, reason: "a mesma coisa duas vezes" }, { findingId: high, reason: "a mesma coisa duas vezes" }]).length, 1);
  });
});

describe("trechos alterados em relação ao modelo", () => {
  it("só o parágrafo que não está no modelo (ignorando espaços)", () => {
    const template = "3.1. O valor é de R$ 1.800,00.\n6.2. O  LOCATÁRIO cuida dos pneus.";
    const text = "3.1. O valor é de R$ 1.800,00.\n6.2. O LOCATÁRIO cuida dos pneus.\n6.3. Cláusula nova escrita à mão.";
    assert.deepEqual(changedParagraphs(template, text), ["6.3. Cláusula nova escrita à mão."]);
  });
});
