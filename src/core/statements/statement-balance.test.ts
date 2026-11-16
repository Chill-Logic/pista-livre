import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { summarizeStatement, withRunningBalance } from "./statement.entity";

// Recorte real do extrato oficial do Inter (out/2026), do mais novo ao mais antigo.
const october = [
  { date: "2026-10-30", amount: -65 }, // saldo 465,11
  { date: "2026-10-29", amount: -189 }, // 530,11
  { date: "2026-10-28", amount: 85 }, // 719,11
  { date: "2026-10-28", amount: -43 }, // 634,11
  { date: "2026-10-27", amount: 85 }, // 677,11
].map((l) => ({ ...l, balance: null as number | null }));

describe("withRunningBalance", () => {
  it("refaz a coluna Saldo do extrato oficial a partir do saldo final", () => {
    const lines = withRunningBalance(october, 465.11);
    assert.deepEqual(
      lines.map((l) => l.balance),
      [465.11, 530.11, 719.11, 634.11, 677.11],
    );
  });

  it("não acumula erro de float", () => {
    const many = Array.from({ length: 200 }, () => ({ amount: 0.1, balance: null }));
    const lines = withRunningBalance(many, 100);
    assert.equal(lines.at(-1)?.balance, 80.1);
  });

  it("sem âncora a coluna fica vazia", () => {
    const lines = withRunningBalance(october, null);
    assert.ok(lines.every((l) => l.balance === null));
  });
});

describe("summarizeStatement com transferência interna", () => {
  it("tira a transferência das entradas e reporta à parte", () => {
    const line = (amount: number, internal: boolean) =>
      ({ amount, internal }) as Parameters<typeof summarizeStatement>[0][number];
    const totals = summarizeStatement([line(540, true), line(85, false), line(-65, false)]);
    assert.equal(totals.inflow, 85);
    assert.equal(totals.outflow, 65);
    assert.equal(totals.internalIn, 540);
    assert.equal(totals.internalCount, 1);
  });
});
