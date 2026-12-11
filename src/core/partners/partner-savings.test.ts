import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { partnerSavings } from "./partner-savings";

const d = (iso: string) => new Date(`${iso}T00:00:00Z`);
const entry = (id: string, day: string, amount: number) => ({ id, savedAt: d(day), amount, notes: null, createdAt: d(day) });
const payout = (id: string, day: string, amount: number) => ({ id, paidAt: d(day), amount, createdAt: d(day) });

describe("caixinha do parceiro", () => {
  it("nada separado: falta separar tudo o que é dele", () => {
    const s = partnerSavings({ received: 921.51, paid: 0, entries: [], payouts: [] });
    assert.equal(s.owed, 921.51);
    assert.equal(s.saved, 0);
    assert.equal(s.toSave, 921.51);
  });
  it("separou tudo: zera; entrou mais dinheiro: só a diferença", () => {
    const entries = [entry("e1", "2026-12-11", 921.51)];
    assert.equal(partnerSavings({ received: 921.51, paid: 0, entries, payouts: [] }).toSave, 0);
    const later = partnerSavings({ received: 1421.51, paid: 0, entries, payouts: [] });
    assert.equal(later.toSave, 500);
    assert.equal(later.saved, 921.51);
  });
  it("repasse sai da caixinha primeiro; o que faltar, do caixa geral", () => {
    const s = partnerSavings({
      received: 2822.58,
      paid: 2822.58,
      entries: [entry("e1", "2026-12-11", 921.51)],
      payouts: [payout("p1", "2027-01-05", 2822.58)],
    });
    assert.equal(s.saved, 0);
    assert.equal(s.toSave, 0);
    const p = s.movements.find((m) => m.kind === "PAYOUT");
    assert.ok(p && p.kind === "PAYOUT");
    assert.equal(p.fromBox, 921.51);
    assert.equal(p.fromCash, 1901.07);
  });
  it("caixinha vazia: o repasse saiu todo do caixa geral", () => {
    const s = partnerSavings({ received: 566.67, paid: 566.67, entries: [], payouts: [payout("p1", "2026-12-05", 566.67)] });
    const p = s.movements[0];
    assert.ok(p.kind === "PAYOUT");
    assert.equal(p.fromBox, 0);
    assert.equal(p.fromCash, 566.67);
    assert.equal(s.toSave, 0);
  });
  it("separou e pagou no mesmo dia: a separação vem antes", () => {
    const s = partnerSavings({
      received: 500,
      paid: 500,
      entries: [entry("e1", "2026-12-05", 500)],
      payouts: [payout("p1", "2026-12-05", 500)],
    });
    assert.equal(s.saved, 0);
    assert.equal(s.movements[0].kind, "PAYOUT");
    assert.equal(s.movements[0].kind === "PAYOUT" && s.movements[0].fromBox, 500);
  });
  it("caixinha acima do que é dele (estorno): separado a mais", () => {
    const s = partnerSavings({ received: 800, paid: 0, entries: [entry("e1", "2026-12-11", 1000)], payouts: [] });
    assert.equal(s.toSave, 0);
    assert.equal(s.overSaved, 200);
  });
  it("histórico do mais novo para o mais antigo, com o saldo depois de cada um", () => {
    const s = partnerSavings({
      received: 1500,
      paid: 600,
      entries: [entry("e1", "2026-12-01", 600), entry("e2", "2026-12-10", 400)],
      payouts: [payout("p1", "2026-12-05", 600)],
    });
    assert.deepEqual(s.movements.map((m) => [m.id, m.balance]), [["e2", 400], ["p1", 0], ["e1", 600]]);
    assert.equal(s.toSave, 500);
  });
});
