import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CANCEL_PENDING_TOOL,
  CONFIRM_PENDING_TOOL,
  choicesAsText,
  pendingActionTools,
  pendingActionsContext,
  pendingIdFrom,
  whatsappRules,
} from "./whatsapp-surface";

const at = (iso: string) => new Date(iso);

describe("WhatsApp: ações aprovadas conversando", () => {
  it("sem pendência, nada no contexto", () => {
    assert.equal(pendingActionsContext([]), "");
  });

  it("lista as pendências da pessoa com o horário de Brasília e ensina a decidir", () => {
    const text = pendingActionsContext([
      {
        id: "a1",
        summary: "Lançar débito de R$ 150,00 para Fulano",
        createdAt: at("2026-11-20T13:00:00Z"),
        expiresAt: at("2026-11-20T13:10:00Z"),
      },
    ]);
    assert.match(text, /acao_id a1: Lançar débito de R\$ 150,00 para Fulano/);
    assert.match(text, /pedida às 10:00, vale até 10:10/);
    assert.match(text, new RegExp(CONFIRM_PENDING_TOOL));
    assert.match(text, new RegExp(CANCEL_PENDING_TOOL));
    assert.match(text, /manda bala/);
  });

  it("as duas ferramentas pedem o acao_id", () => {
    const tools = pendingActionTools();
    assert.deepEqual(tools.map((t) => t.name), [CONFIRM_PENDING_TOOL, CANCEL_PENDING_TOOL]);
    for (const t of tools) assert.deepEqual(t.inputSchema.required, ["acao_id"]);
  });

  it("só aceita um acao_id que está na lista da pessoa", () => {
    const pending = [{ id: "a1" }, { id: "a2" }];
    assert.equal(pendingIdFrom({ acao_id: "a2" }, pending), "a2");
    assert.equal(pendingIdFrom({ acao_id: "de-outra-pessoa" }, pending), null);
    assert.equal(pendingIdFrom({}, pending), null);
    assert.equal(pendingIdFrom(null, pending), null);
  });

  it("as regras do canal mandam aprovar conversando, não na tela", () => {
    const rules = whatsappRules("Jhonathan");
    assert.match(rules, /falando com Jhonathan/);
    assert.match(rules, /aprova AQUI, conversando/);
    assert.doesNotMatch(rules, /confirmar no sistema/);
    assert.match(rules, /não repita a pergunta/);
  });
});

describe("WhatsApp: opções viram texto", () => {
  it("sem opções, a resposta fica igual", () => {
    assert.equal(choicesAsText("Pronto.", null), "Pronto.");
    assert.equal(choicesAsText("Pronto.", { options: [] }), "Pronto.");
  });

  it("numera as opções e diz como responder", () => {
    assert.equal(
      choicesAsText("Não achei esse nome exatamente.", {
        question: "Qual destes você quis dizer?",
        options: ["Ruan Soares", "Ruan Lima", "Nenhum desses"],
      }),
      "Não achei esse nome exatamente.\n\nQual destes você quis dizer?\n\n1. Ruan Soares\n2. Ruan Lima\n3. Nenhum desses\n\nResponda com o número ou o nome.",
    );
  });

  it("a pergunta não sai duas vezes quando a IA já perguntou no texto", () => {
    assert.equal(
      choicesAsText('Não achei "Danyel" exatamente. Encontrei Daniel Ribeiro. É esse o cliente?', {
        question: "Não achei esse nome exatamente. É este cliente?",
        options: ["Daniel Ribeiro das Flores", "Nenhum desses"],
      }),
      "Não achei esse nome exatamente. É este cliente?\n\n1. Daniel Ribeiro das Flores\n2. Nenhum desses\n\nResponda com o número ou o nome.",
    );
  });

  it("sem pergunta das opções, o texto da IA fica (é ele que pergunta)", () => {
    assert.equal(
      choicesAsText("Qual dos dois?", { options: ["A", "B"] }),
      "Qual dos dois?\n\n1. A\n2. B\n\nResponda com o número ou o nome.",
    );
  });

  it("resposta vazia (só as opções) ainda sai legível", () => {
    assert.equal(
      choicesAsText("", { question: "Qual?", options: ["A", "B"] }),
      "Qual?\n\n1. A\n2. B\n\nResponda com o número ou o nome.",
    );
  });
});
