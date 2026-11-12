import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { findGuideSections, renderGuide, SYSTEM_GUIDE } from "./system-guide";

const first = (q: string) => findGuideSections(q)[0]?.id;

describe("manual do sistema", () => {
  it("acha a seção pelo jeito que a equipe pergunta", () => {
    assert.equal(first("link que o cliente preenche"), "questionario");
    assert.equal(first("quero alugar"), "questionario");
    assert.equal(first("gerar contrato"), "gerar-contrato");
    assert.equal(first("dar baixa"), "recebimento");
    assert.equal(first("cobrança automática"), "cobranca-automatica");
    assert.equal(first("enviar para assinatura"), "assinatura");
    assert.equal(first("permissões da ia"), "usuarios-ia");
  });
  it("assunto sem relação não acha nada (vai o índice)", () => {
    assert.deepEqual(findGuideSections("quicksort em python"), []);
  });
  it("preenche os endereços e os ids são únicos", () => {
    const q = SYSTEM_GUIDE.find((s) => s.id === "questionario")!;
    assert.match(renderGuide(q, { gestao: "https://g", cliente: "https://c" }), /https:\/\/c\/quero-alugar/);
    assert.equal(new Set(SYSTEM_GUIDE.map((s) => s.id)).size, SYSTEM_GUIDE.length);
  });
});
