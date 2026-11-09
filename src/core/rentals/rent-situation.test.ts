import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { RentStatement, StatementCycle } from "./rent-statement";
import { rentSituation } from "./rent-situation";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const TODAY = d("2026-11-09");

const cycle = (start: string, p: Partial<StatementCycle> = {}): StatementCycle => ({
  start: d(start),
  end: d(start),
  due: d(start),
  period: "DAILY",
  state: "PAID",
  amount: 100,
  paid: 100,
  missing: 0,
  paidBy: [],
  paidLate: false,
  reason: null,
  ...p,
});

const statement = (p: Partial<RentStatement>): RentStatement =>
  ({
    mode: "OLDEST",
    from: d("2026-11-01"),
    through: TODAY,
    rate: 100,
    days: [],
    cycles: [],
    payments: [],
    totalPaid: 0,
    balance: 0,
    credit: 0,
    openDays: 0,
    openFrom: null,
    paidThrough: null,
    current: null,
    ...p,
  }) as RentStatement;

describe("rentSituation", () => {
  it("daily up to date: today's paid, no delay", () => {
    const s = rentSituation(
      statement({
        cycles: [cycle("2026-11-08"), cycle("2026-11-09")],
        payments: [
          { paidAt: d("2026-11-08"), amount: 100, kind: "payment" },
          { paidAt: d("2026-11-09"), amount: 100, kind: "payment" },
          { paidAt: d("2026-11-09"), amount: 5, kind: "credit" },
        ],
      }),
      TODAY,
    );
    assert.equal(s.todayCycle.state, "PAID");
    assert.equal(s.daysLate, 0);
    assert.equal(s.lateSince, null);
    assert.equal(s.overdueAmount, 0);
    assert.deepEqual(s.lastPayment, { at: d("2026-11-09"), amount: 100 });
  });

  it("daily behind: days late from the oldest unpaid due date; today's open is not late yet", () => {
    const s = rentSituation(
      statement({
        cycles: [
          cycle("2026-11-05"),
          cycle("2026-11-06", { state: "PARTIAL", paid: 40.1, missing: 59.9 }),
          cycle("2026-11-07", { state: "WAIVED", amount: 0, paid: 0 }),
          cycle("2026-11-08", { state: "OPEN", paid: 0, missing: 100.2 }),
          cycle("2026-11-09", { state: "OPEN", paid: 0, missing: 100 }),
        ],
        balance: 260.1,
      }),
      TODAY,
    );
    assert.equal(s.todayCycle.state, "OPEN");
    assert.equal(s.todayCycle.missing, 100);
    assert.equal(s.daysLate, 3);
    assert.deepEqual(s.lateSince, d("2026-11-06"));
    assert.equal(s.lateCycles, 2);
    assert.equal(s.overdueAmount, 160.1);
    assert.equal(s.balance, 260.1);
  });

  it("weekly post-paid mid-week: today's cycle is upcoming, next due is the cycle's", () => {
    const current = {
      start: d("2026-11-06"),
      end: d("2026-11-12"),
      due: d("2026-11-12"),
      period: "WEEKLY" as const,
      accrued: 200,
      amount: 500,
    };
    const s = rentSituation(
      statement({
        cycles: [
          cycle("2026-10-30", { end: d("2026-11-05"), due: d("2026-11-05"), period: "WEEKLY", amount: 500, paid: 500 }),
          cycle("2026-11-06", { end: d("2026-11-12"), due: d("2026-11-12"), period: "WEEKLY", state: "UPCOMING", amount: 500, paid: 0 }),
        ],
        current,
      }),
      TODAY,
    );
    assert.equal(s.todayCycle.state, "UPCOMING");
    assert.equal(s.todayCycle.period, "WEEKLY");
    assert.deepEqual(s.nextDue, d("2026-11-12"));
    assert.equal(s.daysLate, 0);
    assert.equal(s.lastPayment, null);
  });

  it("no cycle covers today (day off): NONE", () => {
    const s = rentSituation(statement({ cycles: [cycle("2026-11-07")] }), TODAY);
    assert.equal(s.todayCycle.state, "NONE");
  });
});
