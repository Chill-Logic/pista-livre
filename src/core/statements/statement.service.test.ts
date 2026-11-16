import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { StatementService } from "./statement.service";
import type { BankReadPort, BankTransaction } from "../ports/bank-read.port";
import type { StatementRepository } from "./statement.repository";
import type { StatementNote } from "./statement.entity";

const CNPJ = "66792258000186";
const company = { legalName: "PISTA LIVRE LOCACOES LTDA", document: "66.792.258/0001-86" };

const tx = (patch: Partial<BankTransaction>): BankTransaction => ({
  date: "2026-10-26",
  type: "PIX",
  operation: "C",
  amount: 0,
  title: "Pix recebido",
  description: null,
  ...patch,
});

function service(
  items: BankTransaction[],
  notes: Partial<StatementNote>[] = [],
  asaasItems: Record<string, unknown>[] = [],
) {
  const bank = {
    getBalance: async () => ({ available: 592.11, total: 592.11 }),
    getStatement: async () => ({ items }),
  } as unknown as BankReadPort;
  const repo = {
    notesByKeys: async (_source: string, keys: string[]) =>
      notes.filter((n) => keys.includes(n.transactionKey as string)),
  } as unknown as StatementRepository;
  const asaas = {
    listTransactions: async () => ({ items: asaasItems, hasMore: false }),
  };
  return new StatementService(
    repo,
    asaas as never,
    bank,
    {} as never,
    {} as never,
    async () => [],
    async () => company,
    (c) => c ?? "",
  );
}

// Dentro do dia o Inter devolve do mais novo ao mais antigo (como no extrato oficial).
const october = [
  // Entrada vinda da nossa outra conta: o Inter não repete o recebedor (somos nós).
  tx({ amount: 540, description: "Pista Livre Locacoes Ltda",
    parties: { payerDocument: CNPJ, payeeDocument: null } }),
  // Contraparte só por nome, sem documento: não dá para afirmar que é interna.
  tx({ amount: 40, description: "Pista Livre Locacoes Ltda",
    parties: { payerDocument: null, payeeDocument: null } }),
  tx({ amount: 410.93, operation: "D", title: "Pix enviado", description: "Mz2 Consultoria",
    parties: { payerDocument: CNPJ, payeeDocument: "11222333000144" } }),
  // Nosso lado informado com OUTRO documento: não é a nossa conta, não marca.
  tx({ amount: 77, description: "Pista Livre Locacoes Ltda",
    parties: { payerDocument: CNPJ, payeeDocument: "99888777000166" } }),
];

describe("StatementService.load (Inter)", () => {
  it("marca sozinha só quando a contraparte (com CNPJ) e a nossa conta são a empresa", async () => {
    const view = await service(october).load("INTER", { start: "2026-10-01", end: "2026-10-31" });
    const byAmount = new Map(view.lines.map((l) => [Math.abs(l.amount), l]));
    assert.equal(byAmount.get(540)?.internal, true);
    assert.equal(byAmount.get(40)?.internal, false);
    assert.equal(byAmount.get(40)?.internalSuggested, true);
    assert.equal(byAmount.get(410.93)?.internal, false);
    assert.equal(byAmount.get(77)?.internal, false);
    assert.equal(view.totals.internalIn, 540);
    assert.equal(view.totals.inflow, 117);
  });

  it("a decisão do operador (não é interna) vence a marcação automática", async () => {
    const svc = service(october, []);
    const first = await svc.load("INTER", { start: "2026-10-01", end: "2026-10-31" });
    const key = first.lines.find((l) => l.amount === 540)!.key;
    const view = await service(october, [{ transactionKey: key, note: "", internal: false }]).load(
      "INTER",
      { start: "2026-10-01", end: "2026-10-31" },
    );
    assert.equal(view.lines.find((l) => l.amount === 540)?.internal, false);
  });

  it("mantém a ordem do dia do Inter e monta o saldo corrido (26/10 do extrato oficial)", async () => {
    const day = october.slice(0, 1).concat(october[2]);
    const view = await service(day).load("INTER", { start: "2026-10-01", end: "2026-10-31" });
    assert.deepEqual(
      view.lines.map((l) => [l.amount, l.balance]),
      [
        [540, 592.11],
        [-410.93, 52.11],
      ],
    );
  });
});

describe("StatementService.load (Asaas)", () => {
  const asaasItems = [
    { id: "t540", date: "2026-10-26", type: "TRANSFER", value: -540, balance: 10,
      description: "Transação via Pix com chave para PISTA LIVRE LOCACOES LTDA" },
    { id: "t40", date: "2026-10-23", type: "TRANSFER", value: -40, balance: 550,
      description: "Transação via Pix com chave para PISTA LIVRE LOCACOES LTDA" },
    // Mesmo valor e dia de uma entrada nossa, mas para outra pessoa: não casa.
    { id: "t77", date: "2026-10-26", type: "TRANSFER", value: -77, balance: 590,
      description: "Transação via Pix com chave para FULANO DE TAL" },
  ];
  const inter = [
    tx({ date: "2026-10-26", amount: 540, parties: { payerDocument: CNPJ, payeeDocument: null } }),
    tx({ date: "2026-10-26", amount: 77, parties: { payerDocument: CNPJ, payeeDocument: null } }),
    // Entrada sem documento: não confirma o saque de 40.
    tx({ date: "2026-10-23", amount: 40, parties: { payerDocument: null, payeeDocument: null } }),
  ];
  const period = { start: "2026-10-01", end: "2026-10-31" };

  it("marca o saque que o Inter confirma ter recebido do nosso CNPJ", async () => {
    const view = await service(inter, [], asaasItems).load("ASAAS", period);
    const byKey = new Map(view.lines.map((l) => [l.key, l.internal]));
    assert.equal(byKey.get("t540"), true);
    assert.equal(byKey.get("t40"), false);
    assert.equal(byKey.get("t77"), false);
    assert.equal(view.totals.internalOut, 540);
  });

  it("entrada do Inter desmarcada pelo operador não confirma o saque", async () => {
    const first = await service(inter).load("INTER", period);
    const key = first.lines.find((l) => l.amount === 540)!.key;
    const view = await service(inter, [{ transactionKey: key, note: "", internal: false }], asaasItems)
      .load("ASAAS", period);
    assert.equal(view.lines.find((l) => l.key === "t540")?.internal, false);
  });

  it("entrada do Inter marcada à mão confirma o saque", async () => {
    const first = await service(inter).load("INTER", period);
    const key = first.lines.find((l) => l.amount === 40)!.key;
    const view = await service(inter, [{ transactionKey: key, note: "", internal: true }], asaasItems)
      .load("ASAAS", period);
    assert.equal(view.lines.find((l) => l.key === "t40")?.internal, true);
  });
});

describe("StatementService.load (Inter) — empresa só de um lado", () => {
  const period = { start: "2026-11-01", end: "2026-11-30" };
  it("boleto pago a terceiro não mostra o nosso CNPJ nem acende 'talvez interna'", async () => {
    const view = await service([
      // Sem recebedor no detalhes: o nome vem da descrição, o CNPJ é o nosso (pagador).
      tx({ date: "2026-11-16", operation: "D", type: "PAGAMENTO", title: "Pagamento de Título",
        description: "HINOVA PAY INSTITUICAO DE PAGA", amount: 205.42,
        counterparty: { name: null, document: CNPJ, endToEndId: null },
        parties: { payerDocument: CNPJ, payeeDocument: null } }),
      // Nome do outro, documento nosso (vazou do lado pagador).
      tx({ date: "2026-11-16", operation: "D", type: "PAGAMENTO", title: "Pagamento de Título",
        description: "BANCO PAN SA - AUTO PAN", amount: 609.67,
        counterparty: { name: "BANCO PAN SA - AUTO PAN", document: CNPJ, endToEndId: null },
        parties: { payerDocument: CNPJ, payeeDocument: null } }),
    ]).load("INTER", period);
    for (const line of view.lines) {
      assert.equal(line.counterparty?.includes(CNPJ), false, line.counterparty ?? "");
      assert.equal(line.internalSuggested, false, line.counterparty ?? "");
      assert.equal(line.internal, false);
    }
  });

  it("pix vindo da nossa outra conta continua sugerido e marcado", async () => {
    const view = await service([
      tx({ date: "2026-11-16", amount: 300, description: "Pista Livre Locacoes Ltda",
        counterparty: { name: "Pista Livre Locacoes Ltda", document: CNPJ, endToEndId: null },
        parties: { payerDocument: CNPJ, payeeDocument: null } }),
    ]).load("INTER", period);
    assert.equal(view.lines[0].internalSuggested, true);
    assert.equal(view.lines[0].internal, true);
    assert.ok(view.lines[0].counterparty?.includes(CNPJ));
  });
});
