import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { offTopicReply } from "./help-intent";
import { confirmationFromReads } from "./fuzzy-fallback";

describe("confirmationFromReads", () => {
  it("um parecido: pergunta sim/não antes de qualquer dado", () => {
    const c = confirmationFromReads([{ result: { encontrados: 0, parecidos: [{ id: "1", nome: "Willamys Tavares" }] } }]);
    assert.deepEqual(c?.choices, {
      question: "Você quis dizer Willamys Tavares?",
      options: ["Sim, Willamys Tavares", "Não, é outra pessoa"],
    });
  });
  it("vários: lista + nenhum desses; sem parecidos: nada", () => {
    const c = confirmationFromReads([
      { result: { parecidos: [{ id: "1", nome: "Willamys" }, { id: "2", nome: "William" }] } },
      { result: [{ id: "x" }] },
    ]);
    assert.deepEqual(c?.choices.options, ["Willamys", "William", "Nenhum desses"]);
    assert.equal(confirmationFromReads([{ result: [] }, { result: { total: 1 } }]), null);
  });
});

describe("offTopicReply", () => {
  it("não repete a recusa anterior", () => {
    const first = offTopicReply();
    for (let i = 0; i < 20; i++) assert.notEqual(offTopicReply(`[Respondi sem consultar ferramentas]\n${first}`), first);
  });
});
