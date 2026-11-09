import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  customerResults,
  delinquencyRate,
  isOverdue,
  sumMoney,
  summarizeCharges,
  type ChargeFact,
} from "./customer-result";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const TODAY = d("2026-11-09");
const charge = (p: Partial<ChargeFact>): ChargeFact => ({
  customerId: "a",
  status: "PENDING",
  amount: 100,
  paidValue: null,
  dueDate: d("2026-11-20"),
  paidAt: null,
  ...p,
});

describe("sumMoney", () => {
  it("adds in cents, without floating-point residue", () => {
    assert.equal(sumMoney([0.1, 0.2]), 0.3);
    assert.equal(sumMoney(Array(10).fill(0.1)), 1);
    assert.equal(sumMoney([]), 0);
  });
});

describe("isOverdue", () => {
  it("PENDING due before today is late; due today is not", () => {
    assert.equal(isOverdue({ status: "PENDING", dueDate: d("2026-11-08") }, TODAY), true);
    assert.equal(isOverdue({ status: "PENDING", dueDate: d("2026-11-09") }, TODAY), false);
    assert.equal(isOverdue({ status: "OVERDUE", dueDate: null }, TODAY), true);
    assert.equal(isOverdue({ status: "RECEIVED", dueDate: d("2026-01-01") }, TODAY), false);
  });
});

describe("summarizeCharges", () => {
  const period = { from: "2026-11-01", to: "2026-11-30" };
  const charges = [
    charge({ status: "RECEIVED", amount: 100.1, paidValue: 110.2, dueDate: d("2026-11-02"), paidAt: d("2026-11-05") }),
    charge({ status: "PENDING", amount: 200.2, dueDate: d("2026-11-03") }), // late
    charge({ status: "OVERDUE", amount: 50, dueDate: d("2026-11-04") }), // late
    charge({ status: "PENDING", amount: 0.1, dueDate: d("2026-11-20") }), // to come due
    charge({ status: "FAILED", amount: 999, dueDate: d("2026-11-05") }), // void
    charge({ status: "RECEIVED", amount: 70, dueDate: d("2026-10-25"), paidAt: d("2026-11-01") }), // paid in, billed before
    charge({ status: "PENDING", amount: 40, dueDate: d("2026-12-01") }), // outside
  ];
  it("classifies each charge by due date (billed/open) and by payment date (received)", () => {
    assert.deepEqual(summarizeCharges(charges, period, TODAY), {
      billed: 350.4,
      billedCount: 4,
      received: 180.2,
      receivedCount: 2,
      open: 250.3,
      openCount: 3,
      overdue: 250.2,
      overdueCount: 2,
    });
  });
  it("no period = everything", () => {
    const t = summarizeCharges(charges, { from: null, to: null }, TODAY);
    assert.equal(t.billed, 460.4);
    assert.equal(t.open, 290.3);
  });
});

describe("delinquencyRate", () => {
  it("overdue over (overdue + pending), 1 decimal", () => {
    assert.equal(delinquencyRate(1, 2), 33.3);
    assert.equal(delinquencyRate(0, 0), 0);
    assert.equal(delinquencyRate(100, 0), 100);
  });
});

describe("customerResults", () => {
  const base = {
    customers: [
      { id: "a", name: "Ana" },
      { id: "b", name: "Bruno" },
      { id: "c", name: "Carla" },
      { id: "z", name: "Zé (sem nada)" },
    ],
    period: { from: null, to: null },
    today: TODAY,
  };

  it("result = received − maintenance − reimbursed − overdue rent, worst first", () => {
    const rows = customerResults({
      ...base,
      charges: [
        charge({ customerId: "a", status: "RECEIVED", amount: 500, paidValue: 500.3, paidAt: d("2026-10-01") }),
        charge({ customerId: "b", status: "RECEIVED", amount: 300, paidAt: d("2026-10-01") }),
        charge({ customerId: "b", status: "OVERDUE", amount: 120.15, dueDate: d("2026-10-10") }),
        charge({ customerId: "c", status: "PENDING", amount: 80, dueDate: d("2026-11-30") }),
        charge({ customerId: "x", status: "RECEIVED", amount: 1, paidAt: d("2026-10-01") }), // out of scope
        charge({ customerId: null, status: "RECEIVED", amount: 1, paidAt: d("2026-10-01") }),
      ],
      debtBalances: [{ customerId: "b", amount: 49.85 }],
      maintenanceCosts: [
        { customerId: "b", amount: 400.1 },
        { customerId: "b", amount: 0.2 },
      ],
      reimbursements: [{ customerId: "a", amount: 0.3 }],
    });
    assert.deepEqual(
      rows.map((r) => [r.name, r.result, r.cashResult, r.stillOwed]),
      [
        ["Bruno", -220.45, -100.3, 170],
        ["Carla", 0, 0, 0],
        ["Ana", 500, 500, 0],
      ],
    );
    const bruno = rows[0];
    assert.equal(bruno.received, 300);
    assert.equal(bruno.overdue, 120.15);
    assert.equal(bruno.debtBalance, 49.85);
    assert.equal(bruno.maintenanceCost, 400.3);
    assert.equal(rows[1].toComeDue, 80);
  });

  it("a customer who never paid is a loss, not zero", () => {
    const rows = customerResults({
      ...base,
      charges: [
        charge({ customerId: "a", status: "RECEIVED", amount: 100, paidAt: d("2026-10-01") }),
        charge({ customerId: "c", status: "OVERDUE", amount: 350, dueDate: d("2026-10-10") }),
      ],
      debtBalances: [],
      maintenanceCosts: [],
      reimbursements: [],
    });
    assert.deepEqual(
      rows.map((r) => [r.name, r.result, r.cashResult]),
      [
        ["Carla", -350, 0],
        ["Ana", 100, 100],
      ],
    );
  });

  it("the customer's debts stay out of the result (the damage is already a maintenance cost)", () => {
    const rows = customerResults({
      ...base,
      charges: [],
      debtBalances: [{ customerId: "a", amount: 500 }],
      maintenanceCosts: [{ customerId: "a", amount: 500 }],
      reimbursements: [],
    });
    assert.deepEqual(rows.map((r) => [r.result, r.stillOwed]), [[-500, 500]]);
  });

  it("same result: whoever still owes more comes first", () => {
    const rows = customerResults({
      ...base,
      charges: [
        charge({ customerId: "a", status: "OVERDUE", amount: 10 }),
        charge({ customerId: "c", status: "OVERDUE", amount: 30 }),
      ],
      debtBalances: [],
      maintenanceCosts: [],
      reimbursements: [],
    });
    assert.deepEqual(rows.map((r) => r.name), ["Carla", "Ana"]);
  });

  it("the period filters payments by payment date and open charges by due date", () => {
    const rows = customerResults({
      ...base,
      period: { from: "2026-11-01", to: "2026-11-30" },
      charges: [
        charge({ customerId: "a", status: "RECEIVED", amount: 100, paidAt: d("2026-10-31") }),
        charge({ customerId: "a", status: "RECEIVED", amount: 40, paidAt: d("2026-11-01") }),
        charge({ customerId: "a", status: "PENDING", amount: 25, dueDate: d("2026-12-01") }),
      ],
      debtBalances: [],
      maintenanceCosts: [],
      reimbursements: [],
    });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].received, 40);
    assert.equal(rows[0].toComeDue, 0);
  });
});
