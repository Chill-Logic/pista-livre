import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { calendarDateOf, isPaymentOpen, isPaymentOverdue, openStatusOn } from "./overdue";

const due = (iso: string) => new Date(`${iso}T00:00:00Z`);

describe("cobrança atrasada: uma regra só", () => {
  it("OVERDUE está atrasada sempre", () => {
    assert.equal(isPaymentOverdue({ status: "OVERDUE", dueDate: due("2026-12-20") }, { year: 2026, month: 12, day: 9 }), true);
  });

  it("PENDING atrasa só a partir do dia seguinte ao vencimento", () => {
    const p = { status: "PENDING", dueDate: due("2026-12-09") };
    assert.equal(isPaymentOverdue(p, { year: 2026, month: 12, day: 9 }), false);
    assert.equal(isPaymentOverdue(p, { year: 2026, month: 12, day: 10 }), true);
  });

  it("instante às 22h de Brasília ainda é o mesmo dia (o servidor já está em amanhã)", () => {
    const p = { status: "PENDING", dueDate: due("2026-12-09") };
    // 2026-12-10T01:00Z = 09/12 22h em Brasília.
    assert.equal(isPaymentOverdue(p, new Date("2026-12-10T01:00:00Z")), false);
    assert.equal(isPaymentOverdue(p, new Date("2026-12-10T12:00:00Z")), true);
  });

  it("paga ou cancelada nunca está atrasada", () => {
    for (const status of ["RECEIVED", "CONFIRMED", "REFUNDED", "FAILED"]) {
      assert.equal(isPaymentOverdue({ status, dueDate: due("2020-01-01") }, { year: 2026, month: 12, day: 9 }), false);
      assert.equal(isPaymentOpen({ status }), false);
    }
    assert.equal(isPaymentOpen({ status: "PENDING" }), true);
  });

  it("data guardada à meia-noite UTC vira o próprio dia", () => {
    assert.deepEqual(calendarDateOf(due("2026-01-31")), { year: 2026, month: 1, day: 31 });
  });

  it("sem vencimento só conta se o provedor já marcou OVERDUE", () => {
    const today = { year: 2026, month: 12, day: 9 };
    assert.equal(isPaymentOverdue({ status: "PENDING", dueDate: null }, today), false);
    assert.equal(isPaymentOverdue({ status: "OVERDUE", dueDate: null }, today), true);
  });

  it("status de uma cobrança reaberta segue a data", () => {
    const today = { year: 2026, month: 12, day: 9 };
    assert.equal(openStatusOn("2026-12-01", today), "OVERDUE");
    assert.equal(openStatusOn(due("2026-12-09"), today), "PENDING");
  });
});
