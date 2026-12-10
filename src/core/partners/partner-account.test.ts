import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  assertPaymentDeletable,
  partnerAccount,
  planPayment,
  reviveStatement,
  serializeStatement,
  type AccountInput,
  type PayoutClosingRecord,
} from "./partner-account";
import type { PayoutDay, PayoutTerms } from "./partner-payout";

const d = (s: string) => new Date(`${s}T00:00:00Z`);

function days(from: string, through: string, state: PayoutDay["state"], paidOn?: string): PayoutDay[] {
  const out: PayoutDay[] = [];
  for (let t = d(from).getTime(); t <= d(through).getTime(); t += 86_400_000) {
    out.push({ date: new Date(t), state, paidOn: paidOn ? d(paidOn) : null, discountOnly: false });
  }
  return out;
}

const terms: PayoutTerms = {
  type: "MANAGEMENT",
  status: "ACTIVE",
  payoutMode: "FIXED",
  fixedPayout: 3000,
  adminFeePercent: 0,
  adminFeeFixed: null,
  shareBase: null,
  sharePercent: null,
  maintenanceFeePercent: 0,
  maintenanceMode: "COST_SHARE",
  costs: { maintenance: "COMPANY", insurance: "COMPANY", tracker: "COMPANY", taxes: "PARTNER", fines: "RENTER" },
  startDate: "2026-11-01",
  endDate: null,
};

/** November fully paid on time; December 1–10 paid; today 2027-01-15. */
function input(over: Partial<AccountInput> = {}): AccountInput {
  return {
    terms,
    vehicles: [{ vehicleId: "v1", label: "Factor", plate: "ABC1D23", joinedAt: "2026-11-01", leftAt: null }],
    rentals: [
      {
        id: "r1",
        code: "LOC-1",
        customerName: "Cliente",
        vehicleId: "v1",
        days: [...days("2026-11-01", "2026-11-30", "PAID", "2026-11-30"), ...days("2026-12-01", "2026-12-10", "PAID", "2026-12-10")],
        receipts: [
          { paidAt: d("2026-11-30"), amount: 3000 },
          { paidAt: d("2026-12-10"), amount: 967.74 },
        ],
      },
    ],
    maintenances: [],
    today: d("2027-01-15"),
    closings: [],
    payments: [],
    payoutDay: 5,
    payoutFrequency: "MONTHLY",
    ...over,
  };
}

function closingFrom(account: ReturnType<typeof partnerAccount>, year: number, month: number, paymentId: string): PayoutClosingRecord {
  const plan = planPayment(account, { year, month, amount: 1, paidAt: d("2027-01-10"), today: d("2027-01-15") });
  const c = plan.find((p) => p.year === year && p.month === month)!;
  return { ...c, paymentId, closedAt: d("2027-01-10") };
}

describe("partnerAccount", () => {
  it("every month from the start; ended months open with their due date, the running one has no payout", () => {
    const a = partnerAccount(input());
    assert.deepEqual(a.months.map((m) => `${m.year}-${m.month}`), ["2026-11", "2026-12", "2027-1"]);
    const [nov, dec, jan] = a.months;
    assert.equal(nov.payout, 3000);
    assert.equal(nov.status, "OPEN");
    assert.deepEqual(nov.dueDate, d("2026-12-05"));
    assert.equal(nov.overdue, true);
    assert.equal(dec.payout, 967.74); // 3000 ÷ 31 × 10
    assert.equal(dec.overdue, true);
    assert.equal(jan.status, "RUNNING");
    assert.equal(jan.payout, 0);
    assert.equal(a.totals.balance, 3967.74);
    assert.equal(a.totals.overdueMonths, 2);
    assert.deepEqual(a.firstOpenMonth, { year: 2026, month: 11 });
  });

  it("payments pay oldest first; partial and credit", () => {
    const pay = (id: string, amount: number, at: string) => ({
      id, amount, paidAt: d(at), referenceYear: 2026, referenceMonth: 11, notes: null, createdAt: d(at),
    });
    const a = partnerAccount(input({ payments: [pay("p1", 2000, "2026-12-05"), pay("p2", 1500, "2027-01-05")] }));
    const [nov, dec] = a.months;
    assert.equal(nov.status, "PAID");
    assert.equal(nov.allocations.length, 2);
    assert.equal(dec.status, "PARTIAL");
    assert.equal(dec.paid, 500);
    assert.equal(dec.missing, 467.74);
    assert.deepEqual(a.payments[1].allocations.map((x) => x.amount), [1000, 500]);

    const over = partnerAccount(input({ payments: [pay("p1", 5000, "2027-01-05")] }));
    assert.equal(over.totals.credit, 1032.26);
    assert.equal(over.payments[0].credit, 1032.26);
    assert.equal(over.totals.balance, 0);
  });

  it("a closed month keeps its numbers; the change shows as an adjustment in the first open month", () => {
    const before = partnerAccount(input());
    const closing = closingFrom(before, 2026, 11, "p1");
    // Later, part of November's rent turns out not received.
    const changed = input({
      closings: [closing],
      rentals: [
        {
          id: "r1",
          code: "LOC-1",
          customerName: "Cliente",
          vehicleId: "v1",
          days: [
            ...days("2026-11-01", "2026-11-25", "PAID", "2026-11-30"),
            ...days("2026-11-26", "2026-11-30", "OPEN"),
            ...days("2026-12-01", "2026-12-10", "PAID", "2026-12-10"),
          ],
          // R$ 500 of November's rent turned out not received (settlement corrected).
          receipts: [
            { paidAt: d("2026-11-30"), amount: 2500 },
            { paidAt: d("2026-12-10"), amount: 967.74 },
          ],
        },
      ],
    });
    const a = partnerAccount(changed);
    const [nov, dec] = a.months;
    assert.equal(nov.closed, true);
    assert.equal(nov.payout, 3000);
    assert.equal(dec.statement.adjustments.length, 1);
    assert.equal(dec.statement.adjustments[0].amount, -500);
    assert.equal(dec.statement.adjustments[0].monthLabel, "novembro de 2026");
    assert.equal(dec.payout, 467.74);

    // Closing December absorbs the adjustment: it doesn't come back in January.
    const decClosing = closingFrom(a, 2026, 12, "p2");
    assert.deepEqual(decClosing.adjustments, [{ year: 2026, month: 11, amount: -500 }]);
    const later = partnerAccount({ ...changed, today: d("2027-02-10"), closings: [closing, decClosing] });
    assert.equal(later.months[2].statement.adjustments.length, 0);
  });

  it("an adjustment bigger than the open month carries as balance (never negative payout)", () => {
    const closing = closingFrom(partnerAccount(input()), 2026, 11, "p1");
    const a = partnerAccount(
      input({
        closings: [closing],
        rentals: [
          {
            id: "r1", code: "LOC-1", customerName: "C", vehicleId: "v1",
            days: [...days("2026-11-01", "2026-11-30", "OPEN"), ...days("2026-12-01", "2026-12-10", "PAID", "2026-12-10")],
            receipts: [{ paidAt: d("2026-12-10"), amount: 967.74 }],
          },
        ],
      }),
    );
    const dec = a.months[1];
    assert.equal(dec.payout, 0);
    assert.equal(dec.statement.totals.carryOut, 2032.26);
    assert.equal(dec.status, "NO_PAYOUT");
  });

  it("planPayment closes the ended open months up to the reference, never the running one", () => {
    const a = partnerAccount(input());
    const plan = planPayment(a, { year: 2026, month: 12, amount: 100, paidAt: d("2027-01-05"), today: d("2027-01-15") });
    assert.deepEqual(plan.map((p) => p.month), [11, 12]);
    assert.throws(() => planPayment(a, { year: 2027, month: 1, amount: 100, paidAt: d("2027-01-05"), today: d("2027-01-15") }), /já terminou/);
    assert.throws(() => planPayment(a, { year: 2026, month: 12, amount: 0, paidAt: d("2027-01-05"), today: d("2027-01-15") }), /valor/);
    assert.throws(() => planPayment(a, { year: 2026, month: 12, amount: 10, paidAt: d("2027-01-20"), today: d("2027-01-15") }), /futuro/);
  });

  it("deleting a payment is blocked while a later month is closed by another one", () => {
    const a = partnerAccount(input());
    const nov = closingFrom(a, 2026, 11, "p1");
    const dec = { ...closingFrom(a, 2026, 12, "p2") };
    assert.throws(() => assertPaymentDeletable([nov, dec], "p1"), /mais recente/);
    assert.doesNotThrow(() => assertPaymentDeletable([nov, dec], "p2"));
  });

  it("snapshot round trip keeps the dates", () => {
    const s = partnerAccount(input()).months[0].statement;
    const back = reviveStatement(serializeStatement(s));
    assert.deepEqual(back.from, s.from);
    assert.deepEqual(back.vehicles[0].rentals[0].periods[0].from, s.vehicles[0].rentals[0].periods[0].from);
    assert.equal(back.totals.payout, s.totals.payout);
  });
});
