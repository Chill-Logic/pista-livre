import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CANCEL_PENDING_TOOL,
  CONFIRM_PENDING_TOOL,
  chatIdOfConversationKey,
  choicesAsText,
  conversationKeyOf,
  decidedActionsContext,
  groupReadScope,
  mayDecideFor,
  pendingActionTools,
  pendingActionsContext,
  pendingIdFrom,
  quotedMessageContext,
  whatsappRules,
} from "./whatsapp-surface";
import { noticeRefsContext } from "./whatsapp-surface";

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
    // "100 reais" answering the preview is a change: cancel and re-propose in the same reply.
    assert.match(text, /mesmo que venha só o dado/);
    assert.match(text, /NA MESMA resposta, chame de novo a ferramenta/);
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
    assert.match(rules, /Nunca sugira outra pessoa/);
    assert.match(rules, /juntam a ESSE registro novo/);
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

describe("WhatsApp: decidir no lugar de quem pediu", () => {
  const jhon = { id: "u1", role: "ADMIN" };
  const gabriel = { id: "u2", role: "ADMIN" };
  const karina = { id: "u3", role: "AGENT" };
  const leo = { id: "u4", role: "AGENT" };

  it("quem pediu sempre decide, em qualquer conversa", () => {
    assert.equal(mayDecideFor(karina, karina, false), true);
  });

  it("no mesmo grupo, nível igual ou acima decide pelo outro", () => {
    assert.equal(mayDecideFor(gabriel, jhon, true), true);
    assert.equal(mayDecideFor(leo, karina, true), true);
    assert.equal(mayDecideFor(jhon, karina, true), true);
  });

  it("agente não decide o pedido de um admin", () => {
    assert.equal(mayDecideFor(karina, jhon, true), false);
  });

  it("fora do grupo onde foi pedida, só quem pediu", () => {
    assert.equal(mayDecideFor(gabriel, jhon, false), false);
  });

  it("papel desconhecido nunca fica acima de ninguém", () => {
    assert.equal(mayDecideFor({ id: "x", role: "PARTNER" }, karina, true), false);
    assert.equal(mayDecideFor(jhon, { id: "y", role: "OWNER" }, true), false);
  });

  it("a chave da conversa só existe em grupo e com app de serviço", () => {
    assert.equal(conversationKeyOf("app1", { id: "123@g.us", group: true }), "wa:app1:123@g.us");
    assert.equal(conversationKeyOf("app1", { id: "5521@s.whatsapp.net", group: false }), null);
    assert.equal(conversationKeyOf(null, { id: "123@g.us", group: true }), null);
    assert.equal(conversationKeyOf("app1", undefined), null);
  });

  it("no grupo, a lista diz quem pediu, marca a proposta respondida e pede os dois nomes", () => {
    const text = pendingActionsContext(
      [
        { id: "a1", summary: "Anotar no cliente Fulano", requestedBy: "Jhonathan", createdAt: at("2026-11-21T13:00:00Z"), expiresAt: at("2026-11-21T13:10:00Z") },
        { id: "a2", summary: "Lançar débito", requestedBy: null, createdAt: at("2026-11-21T13:01:00Z"), expiresAt: at("2026-11-21T13:11:00Z") },
      ],
      { repliedTo: ["a1"] },
    );
    assert.match(text, /NESTE GRUPO/);
    assert.match(text, /acao_id a1: Anotar no cliente Fulano \(pedida por Jhonathan às 10:00/);
    assert.match(text, /acao_id a1.*← a mensagem de agora responde a esta proposta/);
    assert.doesNotMatch(text, /acao_id a2.*← a mensagem/);
    assert.match(text, /Pedido por Fulano, aprovado por Beltrano/);
  });

  it("mensagem que só continua a conversa no grupo não decide", () => {
    const text = pendingActionsContext(
      [{ id: "a1", summary: "Anotar", createdAt: at("2026-11-21T13:00:00Z"), expiresAt: at("2026-11-21T13:10:00Z") }],
      { canDecide: false },
    );
    assert.match(text, /NÃO PODE APROVAR/);
    assert.doesNotMatch(text, new RegExp(CONFIRM_PENDING_TOOL));
  });
});

describe("WhatsApp: o que já foi decidido na conversa", () => {
  it("sem decisões, nada no contexto", () => {
    assert.equal(decidedActionsContext([]), "");
  });

  it("diz o que foi feito, quem pediu e quem decidiu, como fato do sistema", () => {
    const text = decidedActionsContext([
      { summary: "Anotar no cliente Fulano", status: "DONE", decidedAt: at("2026-11-21T03:28:00Z"), requestedBy: "Jhonathan", decidedBy: "Gabriel" },
      { summary: "Lançar débito", status: "FAILED", decidedAt: at("2026-11-21T03:30:00Z"), requestedBy: "Karina", decidedBy: "Karina", error: "Cliente sem locação" },
      { summary: "Abonar dia", status: "CANCELLED", decidedAt: at("2026-11-21T03:31:00Z"), requestedBy: null, decidedBy: null },
    ]);
    assert.match(text, /vale mais que o histórico/);
    assert.match(text, /Anotar no cliente Fulano — FEITA às 00:28 \(pedida por Jhonathan, decidida por Gabriel\)/);
    assert.match(text, /Lançar débito — FALHOU \(Cliente sem locação\)/);
    assert.match(text, /Abonar dia — CANCELADA às 00:31$/m);
  });

  it("a mensagem que não pode decidir manda responder à proposta", () => {
    const text = pendingActionsContext(
      [{ id: "a1", summary: "Anotar", createdAt: at("2026-11-21T13:00:00Z"), expiresAt: at("2026-11-21T13:10:00Z") }],
      { canDecide: false },
    );
    assert.match(text, /NÃO PODE APROVAR NEM RECUSAR/);
    assert.match(text, /Não diga que entendeu como aprovação/);
  });
});

describe("WhatsApp: ler grupos sem vazar para quem lê a resposta", () => {
  const key = "wa:app1:120363406495860957@g.us";

  it("a chave da conversa devolve o id do grupo", () => {
    assert.equal(chatIdOfConversationKey(key), "120363406495860957@g.us");
    assert.equal(chatIdOfConversationKey(null), null);
    assert.equal(chatIdOfConversationKey("lixo"), null);
  });

  it("dentro de um grupo, só aquele grupo, peça o que pedir", () => {
    assert.deepEqual(groupReadScope({ surface: "whatsapp", conversationKey: key }, "livreto"), {
      scope: "here",
      group: "120363406495860957@g.us",
    });
  });

  it("no privado do bot, nas telas e no MCP, os grupos da pessoa", () => {
    assert.deepEqual(groupReadScope({ surface: "whatsapp", privateChat: true }, "livreto"), { scope: "mine", group: "livreto" });
    assert.deepEqual(groupReadScope({}, undefined), { scope: "mine", group: undefined });
  });

  it("WhatsApp sem dizer de que conversa veio: não lê nada", () => {
    assert.deepEqual(groupReadScope({ surface: "whatsapp" }, "livreto"), { scope: "denied" });
  });
});

describe("WhatsApp: áudios e mensagem marcada", () => {
  it("um áudio sem texto nunca é respondido com a transcrição de outro", () => {
    const rules = whatsappRules("Jhonathan");
    assert.match(rules, /é um áudio SEM texto/);
    assert.match(rules, /nunca use a transcrição de um áudio para responder sobre outro/);
  });

  it("\"agora esse\" e \"transcreve\" são sobre a mensagem marcada, não a última do histórico", () => {
    const text = quotedMessageContext("Leonardo Neves", "(áudio) É, Pista Livre, nosso nome tá dando o que falar");
    assert.match(text, /de Leonardo Neves/);
    assert.match(text, /"\(áudio\) É, Pista Livre, nosso nome tá dando o que falar"/);
    assert.match(text, /"agora esse"/);
    assert.match(text, /"transcreve"/);
    assert.match(text, /nunca sobre a última do histórico nem sobre outro áudio/);
  });
});

it("aviso de reembolso citado: acha o id do pedido pelo link", () => {
  const quoted = '🔔 *Reembolso pedido*\nRafael · LOC-O45TWLJQ · R$ 52,00\nhttps://app.gestao.pistalivrelocacoes.com.br/gestao/reembolsos?pedido=cmabc12345xyz';
  const line = noticeRefsContext([quoted, "@estagiario cria a manutenção a partir desse"]);
  assert.ok(line.includes("reembolso_id cmabc12345xyz"));
  assert.equal(noticeRefsContext(["oi", null]), "");
});
