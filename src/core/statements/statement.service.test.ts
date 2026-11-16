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

function service(items: BankTransaction[], notes: Partial<StatementNote>[] = []) {
  const bank = {
    getBalance: async () => ({ available: 592.11, total: 592.11 }),
    getStatement: async () => ({ items }),
  } as unknown as BankReadPort;
  const repo = {
    notesByKeys: async () => notes,
  } as unknown as StatementRepository;
  return new StatementService(
    repo,
    {} as never,
    bank,
    {} as never,
    {} as never,
    async () => [],
    async () => company,
    (c) => c ?? "",
  );
}

// Inter devolve do mais antigo ao mais novo.
const october = [
  tx({ amount: 410.93, operation: "D", title: "Pix enviado", description: "Mz2 Consultoria",
    parties: { payerDocument: CNPJ, payeeDocument: "11222333000144" } }),
  tx({ amount: 540, description: "Pista Livre Locacoes Ltda",
    parties: { payerDocument: CNPJ, payeeDocument: CNPJ } }),
  // Só um lado informado: não dá para afirmar que é interna.
  tx({ amount: 40, description: "Pista Livre Locacoes Ltda",
    parties: { payerDocument: CNPJ, payeeDocument: null } }),
];

describe("StatementService.load (Inter)", () => {
  it("marca sozinha só quando pagador E recebedor são a empresa", async () => {
    const view = await service(october).load("INTER", { start: "2026-10-01", end: "2026-10-31" });
    const byAmount = new Map(view.lines.map((l) => [Math.abs(l.amount), l]));
    assert.equal(byAmount.get(540)?.internal, true);
    assert.equal(byAmount.get(40)?.internal, false);
    assert.equal(byAmount.get(40)?.internalSuggested, true);
    assert.equal(byAmount.get(410.93)?.internal, false);
    assert.equal(view.totals.internalIn, 540);
    assert.equal(view.totals.inflow, 40);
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

  it("monta o saldo corrido do mais novo ao mais antigo, inclusive dentro do dia", async () => {
    const view = await service(october).load("INTER", { start: "2026-10-01", end: "2026-10-31" });
    assert.deepEqual(
      view.lines.map((l) => [l.amount, l.balance]),
      [
        [40, 592.11],
        [540, 552.11],
        [-410.93, 12.11],
      ],
    );
  });
});
