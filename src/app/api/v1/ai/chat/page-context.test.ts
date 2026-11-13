import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { describePage } from "./page-context";

describe("contexto da tela para o assistente", () => {
  it("tela de contrato novo do parceiro manda preparar com o parceiro_id", () => {
    for (const path of ["/gestao/parceiros/abc123/contratos/novo", "/parceiros/abc123/contratos/novo"]) {
      const text = describePage(path);
      assert.match(text, /CRIAR UM CONTRATO NOVO/);
      assert.match(text, /parceiro_id abc123/);
    }
  });
  it("reconhece o texto do contrato, o contrato e a ficha do parceiro", () => {
    assert.match(describePage("/parceiros/contratos/c1/documento"), /rascunho vivo/);
    assert.match(describePage("/parceiros/contratos/c1"), /contrato de parceiro de id c1/);
    assert.match(describePage("/parceiros/p1"), /ficha do parceiro de id p1/);
    assert.doesNotMatch(describePage("/parceiros/novo"), /ficha do parceiro/);
  });
  it("tela desconhecida mantém o caminho; sem tela, nada", () => {
    assert.equal(describePage("/financeiro"), "A pessoa está na tela /financeiro do sistema.");
    assert.equal(describePage(""), "");
  });
});
