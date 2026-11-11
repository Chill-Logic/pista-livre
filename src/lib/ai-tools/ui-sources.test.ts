import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { collectUiSources, uiSourcesFor } from "./ui-sources";

describe("uiSourcesFor", () => {
  it("points a rental read to its screen and section", () => {
    const [s] = uiSourcesFor("ver_locacao", { id: "LOC-1" }, { id: "r1", codigo: "LOC-1" });
    assert.equal(s.screen, "rental");
    assert.equal(s.id, "r1");
    assert.equal(s.section, "summary");
    assert.match(s.label, /LOC-1/);
  });

  it("keeps the rental code of a charge list to be resolved", () => {
    const [s] = uiSourcesFor("buscar_cobrancas", { locacao: "LOC-9" }, [{ id: "p1", locacao: "LOC-9" }]);
    assert.equal(s.id, "LOC-9");
    assert.equal(s.section, "charges");
  });

  it("sends a charge search without a rental to the finance queue", () => {
    const [s] = uiSourcesFor("buscar_cobrancas", {}, []);
    assert.equal(s.screen, "finance");
  });

  it("finds the contract draft from its link", () => {
    const [s] = uiSourcesFor("abrir_rascunho_contrato", {}, {
      rascunho_id: "d1",
      locacao: "LOC-2",
      link: "https://x/gestao/locacoes/r2/contrato/novo?modelo=t%201",
    });
    assert.equal(s.screen, "contract_draft");
    assert.equal(s.id, "r2");
    assert.equal(s.params?.modelo, "t 1");
  });

  it("ignores tools without a screen and repeats", () => {
    const sources = collectUiSources([
      { tool: "buscar_clientes", input: {}, result: [] },
      { tool: "ver_locacao", input: {}, result: { id: "r1", codigo: "LOC-1" } },
      { tool: "ver_locacao", input: {}, result: { id: "r1", codigo: "LOC-1" } },
    ]);
    assert.equal(sources.length, 1);
  });
});

describe("finance sources", () => {
  it("points the cash balance to the finance balances", () => {
    const [s] = uiSourcesFor("saldo_em_caixa", {}, { contas: [] });
    assert.equal(s.screen, "finance");
    assert.equal(s.section, "balances");
  });
  it("opens a debt by its id", () => {
    const [s] = uiSourcesFor("ver_divida", { id: "d1" }, { id: "d1", credor: "Banco X" });
    assert.equal(s.screen, "debt");
    assert.equal(s.id, "d1");
  });
});
