import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  customerModeCommand,
  durationLabel,
  farewellText,
  signedStaffText,
  formatProtocol,
  isGreeting,
  isMenuMessage,
  menuChoice,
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
  it("encerrado não fecha de novo", () => {
    assert.equal(staleCloseReason({ status: "CLOSED", lastMessageAt: at("2026-01-01T00:00:00Z") }, now), null);
  });
});

describe("saudação vira menu; pedido vai para a IA", () => {
  it("reconhece saudações puras", () => {
    for (const t of ["Oi", "oii", "Bom dia!", "oi, tudo bem?", "Olá, boa tarde", "E aí", "oi estagiário"]) {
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
    assert.match(text, /^Oi, Willamys! Sou o Estagiário/);
    assert.equal(isMenuMessage(text), true);
    assert.equal(menuChoice("3"), "Pedir reembolso");
    assert.equal(menuChoice(" 6. "), "Falar com a equipe");
    assert.equal(menuChoice("9"), null);
    assert.equal(menuChoice("3 reais"), null);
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
