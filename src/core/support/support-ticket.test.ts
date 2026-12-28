import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  asksAnythingElse,
  botAwaitsAnswer,
  closesConversation,
  customerModeCommand,
  durationLabel,
  farewellText,
  signedStaffText,
  formatProtocol,
  isGreeting,
  isMenuMessage,
  menuChoice,
  canAct,
  canSee,
  visibleToWhere,
  asksForTeam,
  withNumberedMenu,
  menuText,
  protocolSequence,
  staleCloseReason,
  supportMetrics,
  unreadCustomerMessageIds,
  yesNo,
  type TicketForMetrics,
} from "./support-ticket";

const at = (iso: string) => new Date(iso);

describe("protocolo", () => {
  it("dia + sequência de 4 dígitos, e volta", () => {
    assert.equal(formatProtocol("20261209", 7), "20261209-0007");
    assert.equal(protocolSequence("20261209-0007"), 7);
    assert.equal(protocolSequence("xx"), 0);
  });
});

describe("quando o atendimento fecha sozinho", () => {
  const now = at("2026-12-09T15:00:00Z");
  it("só com o estagiário: 2 h parado", () => {
    assert.equal(staleCloseReason({ status: "BOT", lastMessageAt: at("2026-12-09T13:30:00Z") }, now), null);
    assert.equal(staleCloseReason({ status: "BOT", lastMessageAt: at("2026-12-09T12:59:00Z") }, now), "BOT_IDLE");
  });
  it("com a equipe (pedida ou assumida): 24 h parado", () => {
    assert.equal(staleCloseReason({ status: "HUMAN", lastMessageAt: at("2026-12-09T09:00:00Z") }, now), null);
    assert.equal(staleCloseReason({ status: "WAITING_TEAM", lastMessageAt: at("2026-12-08T14:00:00Z") }, now), "TIMEOUT");
  });
  it("resolvido e perguntou \"mais alguma coisa?\": 30 min parado", () => {
    const quiet = { status: "BOT" as const, lastMessageAt: at("2026-12-09T14:29:00Z"), wrappingUp: true };
    assert.equal(staleCloseReason(quiet, now), "BOT_IDLE");
    assert.equal(staleCloseReason({ ...quiet, lastMessageAt: at("2026-12-09T14:40:00Z") }, now), null);
    assert.equal(staleCloseReason({ ...quiet, wrappingUp: false }, now), null);
  });
  it("encerrado não fecha de novo", () => {
    assert.equal(staleCloseReason({ status: "CLOSED", lastMessageAt: at("2026-01-01T00:00:00Z") }, now), null);
  });
});

describe("saudação vira menu; pedido vai para a IA", () => {
  it("reconhece saudações puras", () => {
    for (const t of ["Oi", "oii", "Bom dia!", "oi, tudo bem?", "Olá, boa tarde", "E aí", "oi estagiário", "Oi Livrinho"]) {
      assert.equal(isGreeting(t), true, t);
    }
  });
  it("não confunde pedido com saudação", () => {
    for (const t of ["oi, quero pagar", "bom dia, preciso de reembolso", "3", "meu boleto", ""]) {
      assert.equal(isGreeting(t), false, t);
    }
  });
});

describe("sim / não ao pedido montado", () => {
  it("respostas curtas e claras", () => {
    assert.equal(yesNo("Sim"), "yes");
    assert.equal(yesNo("pode enviar!"), "yes");
    assert.equal(yesNo("Não"), "no");
    assert.equal(yesNo("cancela"), "no");
  });
  it("resposta com condição vai para a IA", () => {
    assert.equal(yesNo("sim, mas o valor é 90"), null);
    assert.equal(yesNo("talvez"), null);
  });
});

describe("menu", () => {
  it("número escolhe a opção e o texto é reconhecido", () => {
    const text = menuText("Willamys");
    assert.match(text, /^Oi, Willamys! Sou o Livrinho, assistente da Pista Livre\./);
    assert.equal(isMenuMessage(text), true);
    assert.equal(menuChoice("3"), "Pedir reembolso");
    assert.equal(menuChoice(" 6. "), "Falar com a equipe");
    assert.equal(menuChoice("9"), null);
    assert.equal(menuChoice("3 reais"), null);
  });

  it("sem reembolso (cliente cuida do óleo): não oferece e mantém os outros números", () => {
    for (const text of [menuText("Thiago", false), withNumberedMenu("Oi!\n[MENU]", false)]) {
      assert.doesNotMatch(text, /reembolso/i);
      assert.match(text, /3\. Registrar troca de óleo\n4\. Pedir manutenção/);
      assert.match(text, /6\. Falar com a equipe/);
      assert.equal(isMenuMessage(text), true);
    }
    assert.equal(menuChoice("3", false), "Registrar troca de óleo");
    assert.equal(menuChoice("6", false), "Falar com a equipe");
  });
});

describe("pedido de pessoa, de qualquer jeito", () => {
  it("vale como a opção 6", () => {
    for (const text of [
      "Quero falar com um humano",
      "quero falar com uma pessoa",
      "Posso conversar com alguém da equipe?",
      "me passa pra um atendente",
      "chama alguém da equipe",
      "atendente",
      "EQUIPE!",
      "chega de robô",
      "não quero falar com robô, quero gente",
      "tem algum atendente?",
      "atendimento humano por favor",
      "quero falar com o gerente",
    ]) {
      assert.equal(asksForTeam(text), true, text);
    }
  });

  it("o que não é pedido de pessoa fica com o estagiário", () => {
    for (const text of [
      "não preciso falar com atendente",
      "quero pagar minha cobrança",
      "a pessoa da oficina disse que tá pronto",
      "quero falar com o estagiário",
      "Quero falar sobre o veículo",
    ]) {
      assert.equal(asksForTeam(text), false, text);
    }
  });
});

describe("menu sempre numerado", () => {
  it("[MENU] vira o menu numerado", () => {
    const out = withNumberedMenu("Não entendi direito.\n[MENU]");
    assert.match(out, /^Não entendi direito\.\n\nPosso te ajudar com:\n1\. Ver minhas cobranças/);
    assert.match(out, /6\. Falar com a equipe\n\nÉ só responder com o número/);
    assert.equal(isMenuMessage(out), true);
  });

  it("lista de opções escrita pela IA com marcadores vira a numerada", () => {
    const out = withNumberedMenu(
      "Se precisar, é só dizer:\n• Ver cobranças e pegar o link para pagar\n• Ver o extrato da locação\n• Pedir reembolso\n• Pedir manutenção\n• Ver seus pedidos\n• Falar com a equipe\n\nLembrando da foto.",
    );
    assert.equal(
      out,
      "Se precisar, é só dizer:\n1. Ver minhas cobranças e pegar o link para pagar\n2. Ver o extrato da minha locação\n3. Pedir reembolso\n4. Pedir manutenção\n5. Ver meus pedidos (reembolso e manutenção)\n6. Falar com a equipe\n\nLembrando da foto.",
    );
  });

  it("outra lista (ex.: cobranças, os pedidos dele) fica como está", () => {
    const charges = "Suas cobranças:\n- 10/12: R$ 450,00\n- 17/12: R$ 450,00";
    assert.equal(withNumberedMenu(charges), charges);
    const requests =
      "Seus pedidos:\n- Reembolso do pneu, R$ 80 (pendente)\n- Manutenção do freio em 02/12 (aprovada)\n- Reembolso de óleo, R$ 45\n- Cobrança extra de 05/12";
    assert.equal(withNumberedMenu(requests), requests);
  });
});

describe("métricas de SLA", () => {
  const base: TicketForMetrics = {
    status: "CLOSED",
    openedAt: at("2026-12-09T10:00:00Z"),
    firstBotReplyAt: at("2026-12-09T10:00:06Z"),
    escalatedAt: null,
    assignedAt: null,
    firstStaffReplyAt: null,
    closedAt: at("2026-12-09T10:10:00Z"),
    closeReason: "BOT_IDLE",
    customerId: "c1",
    topics: ["cobrancas"],
    assignedUserId: null,
  };
  it("resolvido pelo estagiário, espera da equipe e medianas", () => {
    const escalated: TicketForMetrics = {
      ...base,
      escalatedAt: at("2026-12-09T10:02:00Z"),
      assignedAt: at("2026-12-09T10:06:00Z"),
      firstStaffReplyAt: at("2026-12-09T10:07:00Z"),
      closedAt: at("2026-12-09T10:30:00Z"),
      closeReason: "RESOLVED",
      topics: ["reembolso", "equipe"],
      assignedUserId: "u1",
    };
    const waiting: TicketForMetrics = {
      ...base,
      status: "WAITING_TEAM",
      escalatedAt: at("2026-12-09T11:00:00Z"),
      closedAt: null,
      closeReason: null,
      customerId: null,
      topics: ["equipe"],
    };
    const m = supportMetrics([base, escalated, waiting], at("2026-12-09T11:15:00Z"));
    assert.equal(m.total, 3);
    assert.equal(m.open, 1);
    assert.equal(m.waitingTeam, 1);
    assert.equal(m.resolvedByBot, 1);
    assert.equal(m.botResolutionRate, 50);
    assert.equal(m.escalated, 2);
    assert.equal(m.withoutRegistration, 1);
    assert.equal(m.medianMinutes.waitForTeam, 4);
    assert.equal(m.medianMinutes.firstStaffReply, 5);
    assert.equal(m.medianMinutes.resolution, 20);
    assert.equal(m.medianMinutes.firstBotReply, 0.1);
    assert.equal(m.oldestWaitingMinutes, 15);
    assert.deepEqual(m.topics[0], { topic: "equipe", label: "Falar com a equipe", count: 2 });
    assert.deepEqual(m.byAgent, [{ userId: "u1", assumed: 1, medianWaitMinutes: 4 }]);
  });
  it("sem atendimento, tudo vazio", () => {
    const m = supportMetrics([], at("2026-12-09T11:15:00Z"));
    assert.equal(m.botResolutionRate, null);
    assert.equal(m.medianMinutes.resolution, null);
  });
});

describe("duração em palavras", () => {
  it("min, h e dias", () => {
    assert.equal(durationLabel(0.4), "menos de 1 min");
    assert.equal(durationLabel(4), "4 min");
    assert.equal(durationLabel(80), "1 h 20 min");
    assert.equal(durationLabel(120), "2 h");
    assert.equal(durationLabel(60 * 50), "2 dias");
  });
});

describe("assinatura da equipe e despedida", () => {
  it("assina com o primeiro nome em negrito", () => {
    assert.equal(signedStaffText("Karina Souza", "Já vejo isso"), "*Karina, disse:*\n\nJá vejo isso");
    assert.equal(signedStaffText(null, "oi"), "oi");
    assert.equal(signedStaffText("  ", "oi"), "oi");
  });
  it("despedida pelo horário de Brasília", () => {
    assert.match(farewellText(at("2026-12-09T13:00:00Z")), /Um ótimo dia/); // 10h
    assert.match(farewellText(at("2026-12-09T18:00:00Z")), /Uma ótima tarde/); // 15h
    assert.match(farewellText(at("2026-12-10T01:00:00Z")), /Uma ótima noite/); // 22h
  });
});

describe("modo cliente no privado", () => {
  it("liga e desliga só com o comando exato", () => {
    assert.equal(customerModeCommand("Modo cliente"), "on");
    assert.equal(customerModeCommand("modo cliente!"), "on");
    assert.equal(customerModeCommand("modo equipe"), "off");
    assert.equal(customerModeCommand("Sair do modo cliente."), "off");
    assert.equal(customerModeCommand("o modo cliente é bom?"), null);
    assert.equal(customerModeCommand("cliente"), null);
  });
});

describe("unreadCustomerMessageIds", () => {
  const c = (id: string | null) => ({ author: "CUSTOMER", externalId: id });

  it("só as do cliente depois da última resposta", () => {
    assert.deepEqual(
      unreadCustomerMessageIds([c("A"), { author: "BOT", externalId: "B1" }, c("C"), c("D")]),
      ["C", "D"],
    );
  });

  it("aviso do sistema no meio não conta como resposta", () => {
    assert.deepEqual(
      unreadCustomerMessageIds([{ author: "STAFF", externalId: "S" }, c("A"), { author: "SYSTEM", externalId: null }, c("B")]),
      ["A", "B"],
    );
  });

  it("resposta da equipe que não saiu não conta", () => {
    assert.deepEqual(
      unreadCustomerMessageIds([c("A"), { author: "STAFF", externalId: null, delivery: "FAILED" }, c("B")]),
      ["A", "B"],
    );
  });

  it("já respondida: nada; sem id: pula", () => {
    assert.deepEqual(unreadCustomerMessageIds([c("A"), { author: "STAFF", externalId: "S", delivery: "SENT" }]), []);
    assert.deepEqual(unreadCustomerMessageIds([c(null), c("B")]), ["B"]);
  });

  it("no máximo as últimas `max`", () => {
    assert.deepEqual(unreadCustomerMessageIds([c("A"), c("B"), c("C")], 2), ["B", "C"]);
  });
});

describe("quem vê e quem age no atendimento", () => {
  const karina = { id: "karina", role: "AGENT" };
  const admin = { id: "jhonathan", role: "ADMIN" };
  const deKarina = { assignedUserId: "karina" };
  const livre = { assignedUserId: null };

  it("assumido é de quem assumiu; o ADMIN vê todos", () => {
    assert.equal(canSee(deKarina, karina), true);
    assert.equal(canSee(deKarina, { id: "leo", role: "AGENT" }), false);
    assert.equal(canSee(deKarina, admin), true);
    assert.equal(canSee(livre, { id: "leo", role: "AGENT" }), true);
    assert.deepEqual(visibleToWhere(admin), {});
    assert.deepEqual(visibleToWhere(karina), { OR: [{ assignedUserId: null }, { assignedUserId: "karina" }] });
  });

  it("o ADMIN só lê o de outra pessoa: responder, assumir e encerrar ficam com quem assumiu", () => {
    assert.equal(canAct(deKarina, "jhonathan"), false);
    assert.equal(canAct(deKarina, "karina"), true);
    assert.equal(canAct(livre, "jhonathan"), true);
  });
});

describe("o cliente encerra a conversa com o Livrinho", () => {
  const after = { afterAnythingElse: true, botAsked: false };
  const free = { afterAnythingElse: false, botAsked: false };
  const asked = { afterAnythingElse: false, botAsked: true };
  it("agradecimento e \"só isso\" encerram", () => {
    for (const t of ["Obrigado!", "valeu", "ok, obrigada", "Beleza, valeu pela ajuda", "era só isso", "Só isso, obrigado", "muito obrigado mesmo", "Obgd", "obgda", "Obgdo 👍"]) {
      assert.equal(closesConversation(t, free), true, t);
    }
  });
  it("depois do \"mais alguma coisa?\" também \"não\", \"nada\", \"ok\" e 👍", () => {
    for (const t of ["Não", "nao, obrigado", "nada", "Não precisa", "ok", "tudo certo", "👍", "🙏🏽"]) {
      assert.equal(closesConversation(t, after), true, t);
    }
  });
  it("\"não\" e \"ok\" soltos no meio da conversa não encerram", () => {
    for (const t of ["não", "ok", "👍", "beleza"]) assert.equal(closesConversation(t, free), false, t);
  });
  it("com o Livrinho esperando resposta, nada encerra", () => {
    for (const t of ["obrigado", "só isso"]) assert.equal(closesConversation(t, asked), false, t);
  });
  it("agradecer e pedir outra coisa continua", () => {
    for (const t of ["obrigado, mas e o boleto?", "valeu, quero pedir manutenção também", "não, quero o extrato"]) {
      assert.equal(closesConversation(t, after), false, t);
    }
  });
  it("reconhece a pergunta de fechamento e quando o Livrinho espera resposta", () => {
    assert.equal(asksAnythingElse("Pedido enviado.\n\nPosso ajudar em mais alguma coisa?"), true);
    assert.equal(asksAnythingElse("Precisa de algo mais?"), true);
    assert.equal(asksAnythingElse("Mande a foto do painel."), false);
    assert.equal(botAwaitsAnswer("Mande a foto do painel."), true);
    assert.equal(botAwaitsAnswer("Qual o km do painel?"), true);
    assert.equal(botAwaitsAnswer("Pedido enviado.\n\nPosso ajudar em mais alguma coisa?"), false);
    assert.equal(botAwaitsAnswer("Seu boleto vence em 12/12/2026."), false);
  });
});
