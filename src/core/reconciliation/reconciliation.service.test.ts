import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { StatementService } from "@/core/statements/statement.service";
import type { StatementLine } from "@/core/statements/statement.entity";
import { ReconciliationService, type BankLinkPort, type ReconciliationActions } from "./reconciliation.service";

const line = (patch: Partial<StatementLine>): StatementLine => ({
  key: "inter:1",
  legacyKey: "L1",
  date: "2026-12-05",
  type: "PIX",
  originalDescription: "Pix recebido",
  counterparty: "Ruan Soares Guimaraes · ***.123.456-**",
  counterpartyName: "Ruan Soares Guimaraes",
  endToEndId: "E1",
  note: null,
  suggestion: null,
  internal: false,
  internalSuggested: false,
  amount: 100,
  balance: null,
  ...patch,
});

function setup(lines: StatementLine[], opts: { failSettle?: boolean } = {}) {
  const linked = new Set<string>();
  const calls: string[] = [];
  const links: BankLinkPort = {
    linkedKeys: async (keys) => new Set(keys.filter((k) => linked.has(k))),
    claimPayment: async (paymentId, bankKey) => {
      calls.push(`claim ${paymentId} ${bankKey}`);
      linked.add(bankKey);
    },
    releasePayment: async (paymentId, bankKey) => {
      calls.push(`release ${paymentId} ${bankKey}`);
      linked.delete(bankKey);
    },
  };
  const actions: ReconciliationActions = {
    registerReceipt: async (input) => {
      calls.push(`receipt ${input.rentalId} ${input.bankKey} ${input.amount} ${input.receivedAt} ${input.notes}`);
      linked.add(input.bankKey);
    },
    settleCharge: async (paymentId, input) => {
      if (opts.failSettle) throw new Error("asaas fora");
      calls.push(`settle ${paymentId} ${input.paidValue} ${input.paidAt}`);
    },
  };
  const statements = {
    load: async () => ({ source: "INTER", lines, totals: {}, truncated: false, error: null, warnings: [] }),
  } as unknown as StatementService;
  const data = {
    load: async () => ({
      customers: [{ id: "ruan", name: "Ruan Soares Guimarães" }],
      rentals: [{ id: "r1", code: "LOC-1", customerId: "ruan", ratePeriod: "DAILY", live: true, plate: null }],
      openCharges: [],
      recorded: [],
    }),
  };
  const dismissals = { keysFor: async () => new Set<string>(), dismiss: async () => undefined };
  const service = new ReconciliationService(statements, data, dismissals, links, actions);
  return { service, calls, linked };
}

const accept = {
  bankKey: "inter:1",
  amount: 100,
  date: "2026-12-05",
  payerName: "Ruan",
  userId: "u1",
};

describe("ReconciliationService.accept", () => {
  it("o pix recebido grava a linha do banco usada", async () => {
    const { service, calls } = setup([]);
    await service.accept({ ...accept, targetKey: "receipt:r1" });
    assert.deepEqual(calls, ["receipt r1 inter:1 100 2026-12-05 Conciliado do extrato do Inter — Ruan"]);
  });

  it("a mesma linha duas vezes é recusada com mensagem clara", async () => {
    const { service } = setup([]);
    await service.accept({ ...accept, targetKey: "receipt:r1" });
    await assert.rejects(service.accept({ ...accept, targetKey: "settle:p1" }), /já foi conciliado/);
  });

  it("baixa: liga a linha antes e solta se a baixa falhar", async () => {
    const ok = setup([]);
    await ok.service.accept({ ...accept, targetKey: "settle:p1" });
    assert.deepEqual(ok.calls, ["claim p1 inter:1", "settle p1 100 2026-12-05"]);

    const fail = setup([], { failSettle: true });
    await assert.rejects(fail.service.accept({ ...accept, targetKey: "settle:p1" }), /asaas fora/);
    assert.deepEqual(fail.calls, ["claim p1 inter:1", "release p1 inter:1"]);
    assert.equal(fail.linked.has("inter:1"), false);
  });

  it("recusa alvo e dia inválidos", async () => {
    const { service } = setup([]);
    await assert.rejects(service.accept({ ...accept, targetKey: "line" }), /Sugestão inválida/);
    await assert.rejects(service.accept({ ...accept, targetKey: "receipt:r1", date: "05/12" }), /dia do pix/);
  });
});

describe("ReconciliationService.suggestions", () => {
  it("casa pelo nome estruturado, não pelo texto de tela", async () => {
    const { service } = setup([line({ counterparty: "Outro Nome · 123", counterpartyName: "Ruan Soares Guimaraes" })]);
    const view = await service.suggestions({ start: "2026-12-01", end: "2026-12-05" });
    assert.equal(view.suggestions.length, 1);
    assert.equal(view.suggestions[0].credit.payerName, "Ruan Soares Guimaraes");
  });

  it("linha já ligada some das sugestões", async () => {
    const { service, linked } = setup([line({})]);
    linked.add("inter:1");
    const view = await service.suggestions({ start: "2026-12-01", end: "2026-12-05" });
    assert.equal(view.suggestions.length, 0);
  });
});

describe("ReconciliationService.acceptSuggestion (Livrinho)", () => {
  it("reconfere na confirmação e usa o valor e o dia do pix", async () => {
    const { service, calls } = setup([line({})]);
    const { kind } = await service.acceptSuggestion({ bankKey: "inter:1", targetKey: "receipt:r1", userId: "u1" });
    assert.equal(kind, "receipt");
    assert.match(calls[0], /^receipt r1 inter:1 100 2026-12-05 Pix de Ruan Soares Guimaraes \(conciliado pelo Livrinho\)$/);
  });

  it("conciliado na tela entre a prévia e o sim: recusa", async () => {
    const { service, linked } = setup([line({})]);
    linked.add("inter:1");
    await assert.rejects(
      service.acceptSuggestion({ bankKey: "inter:1", targetKey: "receipt:r1", userId: "u1" }),
      /não está mais esperando/,
    );
  });
});
