import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { installmentPayments } from "./debt.entity";

const plan = [{ amount: 587.15 }, { amount: 587.15 }, { amount: 587.15 }];
const day = (d: string) => new Date(`${d}T12:00:00Z`);
const payment = (amount: number, paidAt: string, patch: { surcharge?: number; discount?: number } = {}) => ({
  amount,
  surcharge: patch.surcharge ?? 0,
  discount: patch.discount ?? 0,
  paidAt: day(paidAt),
  createdAt: day(paidAt),
});

describe("installmentPayments", () => {
  it("a parcela paga com multa mostra o que saiu do caixa e a data", () => {
    const [first, second] = installmentPayments(plan, [
      payment(609.67, "2026-10-02", { surcharge: 22.52 }),
    ]);
    assert.deepEqual(first, { disbursed: 609.67, surcharge: 22.52, paidAt: day("2026-10-02") });
    assert.deepEqual(second, { disbursed: 0, surcharge: 0, paidAt: null });
  });

  it("segue a ordem das datas, não a de lançamento", () => {
    const [first, second] = installmentPayments(plan, [
      payment(587.15, "2026-11-02"),
      payment(587.15, "2026-10-02"),
    ]);
    assert.deepEqual(first.paidAt, day("2026-10-02"));
    assert.deepEqual(second.paidAt, day("2026-11-02"));
  });

  it("um pagamento que cobre duas parcelas reparte o dinheiro sem perder centavo", () => {
    const out = installmentPayments(plan, [payment(1000, "2026-10-02")]);
    assert.equal(out[0].disbursed, 587.15);
    assert.equal(out[1].disbursed, 412.85);
    assert.equal(out[2].disbursed, 0);
  });

  it("parcela paga em dois pedaços fica com a data do último", () => {
    const [first] = installmentPayments(plan, [
      payment(300, "2026-10-02"),
      payment(287.15, "2026-10-10"),
    ]);
    assert.equal(first.disbursed, 587.15);
    assert.deepEqual(first.paidAt, day("2026-10-10"));
  });

  it("desconto abate sem dinheiro: a parcela mostra só o que saiu", () => {
    const [first] = installmentPayments(plan, [
      payment(567.15, "2026-10-02", { discount: 20 }),
    ]);
    assert.equal(first.disbursed, 567.15);
  });
});
