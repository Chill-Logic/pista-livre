import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  partnerPayoutStatement,
  partnerPayoutSummary,
  type PayoutDay,
  type PayoutInput,
  type PayoutTerms,
} from "./partner-payout";

const d = (s: string) => new Date(`${s}T00:00:00Z`);

/** Days from..through (inclusive) with a state and paid day. */
function days(from: string, through: string, state: PayoutDay["state"], paidOn?: string, discountOnly = false): PayoutDay[] {
  const out: PayoutDay[] = [];
  for (let t = d(from).getTime(); t <= d(through).getTime(); t += 86_400_000) {
    out.push({ date: new Date(t), state, paidOn: paidOn ? d(paidOn) : null, discountOnly });
  }
  return out;
}

const fixedTerms: PayoutTerms = {
  type: "INVESTMENT",
  status: "ACTIVE",
  payoutMode: "FIXED",
  fixedPayout: 1000,
  adminFeePercent: 5,
  adminFeeFixed: null,
  shareBase: null,
  sharePercent: null,
  maintenanceFeePercent: 0,
  maintenanceMode: "COST_SHARE",
  costs: { maintenance: "COMPANY", insurance: "COMPANY", tracker: "COMPANY", taxes: "PARTNER", fines: "RENTER" },
  startDate: "2026-11-13",
  endDate: null,
};

const base: PayoutInput = {
  terms: fixedTerms,
  vehicles: [{ vehicleId: "v1", label: "Yamaha Factor 150", plate: "VCJ0F08", joinedAt: "2026-11-13", leftAt: null }],
  rentals: [],
  maintenances: [],
  year: 2026,
  month: 11,
  today: d("2026-11-30"),
};

describe("partnerPayoutStatement — FIXED", () => {
  it("the Daniel case: 18 rented days of November cap 1000 ÷ 30 × 18; R$ 900 received covers it; minus 5%", () => {
    const s = partnerPayoutStatement({
      ...base,
      rentals: [
        {
          id: "r1",
          code: "LOC-1",
          customerName: "Daniel",
          vehicleId: "v1",
          days: [
            ...days("2026-11-13", "2026-11-20", "PAID", "2026-11-19"),
            ...days("2026-11-21", "2026-11-27", "PAID", "2026-11-28"),
            ...days("2026-11-28", "2026-11-30", "UPCOMING"),
          ],
          receipts: [
            { paidAt: d("2026-11-19"), amount: 450 },
            { paidAt: d("2026-11-28"), amount: 450 },
          ],
        },
      ],
    });
    const v = s.vehicles[0];
    assert.equal(v.paidDays, 15);
    assert.equal(v.cash?.cap, 600);
    assert.equal(v.cash?.capDays, 18);
    assert.equal(v.cash?.cash, 900);
    assert.equal(v.cash?.from.toISOString().slice(0, 10), "2026-11-13");
    assert.equal(v.cash?.through.toISOString().slice(0, 10), "2026-12-05");
    assert.equal(v.gross, 600);
    assert.equal(v.fee, 30);
    assert.equal(v.net, 570);
    assert.equal(v.received, 900);
    assert.equal(v.rentals[0].upcomingDays, 3);
    assert.equal(s.totals.payout, 570);
    assert.equal(s.partial, true);
    assert.equal(s.monthLabel, "novembro de 2026");
  });

  it("a whole month rented, R$ 1.800 received on 15/12 (the Cleiton case): the fixed amount", () => {
    const s = partnerPayoutStatement({
      ...base,
      terms: { ...fixedTerms, adminFeePercent: 0, startDate: "2026-12-01" },
      vehicles: [{ ...base.vehicles[0], joinedAt: "2026-12-01" }],
      year: 2026,
      month: 12,
      today: d("2027-01-05"),
      rentals: [
        {
          id: "r",
          code: "LOC",
          customerName: "X",
          vehicleId: "v1",
          days: [...days("2026-12-01", "2026-12-15", "PAID", "2026-12-15"), ...days("2026-12-16", "2026-12-31", "OPEN")],
          receipts: [{ paidAt: d("2026-12-15"), amount: 1800 }],
        },
      ],
    });
    assert.equal(s.totals.payout, 1000);
    assert.equal(s.vehicles[0].cash?.shortfall, 0);
    assert.equal(s.daysInMonth, 31);
    assert.equal(s.partial, false);
  });

  it("rent short of the cap waits; the next payout pays it first, then its own cap", () => {
    const rentals = [
      {
        id: "r",
        code: "LOC",
        customerName: "X",
        vehicleId: "v1",
        days: days("2026-11-13", "2027-01-31", "PAID", "2026-12-01"),
        receipts: [
          { paidAt: d("2026-11-20"), amount: 200 }, // November's window: 13/11 to 05/12
          { paidAt: d("2026-12-20"), amount: 1800 }, // December's: 06/12 to 05/01
        ],
      },
    ];
    const terms = { ...fixedTerms, adminFeePercent: 0 };
    const nov = partnerPayoutStatement({ ...base, terms, rentals, today: d("2027-01-10") });
    assert.equal(nov.vehicles[0].cash?.cap, 600); // 13–30/11
    assert.equal(nov.vehicles[0].gross, 200);
    assert.equal(nov.vehicles[0].cash?.shortfall, 400);
    const dec = partnerPayoutStatement({ ...base, terms, rentals, month: 12, today: d("2027-01-10") });
    assert.equal(dec.vehicles[0].cash?.pendingIn, 400);
    assert.equal(dec.vehicles[0].gross, 1400); // 400 of November + December's 1000
    assert.equal(dec.vehicles[0].cash?.shortfall, 0);
    // Nothing more came in: January waits.
    const jan = partnerPayoutStatement({ ...base, terms, rentals, year: 2027, month: 1, today: d("2027-02-10") });
    assert.equal(jan.vehicles[0].gross, 0);
    assert.equal(jan.vehicles[0].cash?.shortfall, 1000);
  });

  it("discount-only, unpaid and waived days don't count; days outside the vehicle's window neither", () => {
    const s = partnerPayoutStatement({
      ...base,
      vehicles: [{ ...base.vehicles[0], joinedAt: "2026-11-15" }],
      rentals: [
        {
          id: "r",
          code: "LOC",
          customerName: "X",
          vehicleId: "v1",
          days: [
            ...days("2026-11-13", "2026-11-16", "PAID", "2026-11-16"), // 13–14 before joining
            ...days("2026-11-17", "2026-11-18", "PAID", "2026-11-18", true),
            ...days("2026-11-19", "2026-11-20", "WAIVED"),
            ...days("2026-11-21", "2026-11-23", "OPEN"),
          ],
          receipts: [],
        },
      ],
    });
    const r = s.vehicles[0].rentals[0];
    assert.equal(r.paidDays, 2);
    assert.equal(r.discountDays, 2);
    assert.equal(r.waivedDays, 2);
    assert.equal(r.unpaidDays, 3);
    assert.equal(s.vehicles[0].contractDays, 16);
    // Cap: 15, 16 and 21–23/11 (not before joining, not discount-only, not waived).
    assert.equal(s.vehicles[0].cash?.capDays, 5);
  });

  it("maintenance off the payout; above it, pays 0 and carries to the next month", () => {
    const terms: PayoutTerms = { ...fixedTerms, adminFeePercent: 0, maintenanceFeePercent: 10, maintenanceMode: "COST_PLUS_FEE" };
    const rentals = [
      {
        id: "r",
        code: "LOC",
        customerName: "X",
        vehicleId: "v1",
        days: [...days("2026-11-13", "2026-11-15", "PAID", "2026-11-15"), ...days("2026-12-01", "2026-12-31", "PAID", "2026-12-01")],
        receipts: [
          { paidAt: d("2026-11-15"), amount: 100 },
          { paidAt: d("2026-12-10"), amount: 1000 },
        ],
      },
    ];
    const maintenances = [
      { id: "m1", vehicleId: "v1", performedAt: d("2026-11-14"), cost: 200, payer: "COMPANY" as const, description: "Pneu" },
      { id: "m2", vehicleId: "v1", performedAt: d("2026-11-14"), cost: 999, payer: "CUSTOMER_NOT_REIMBURSED" as const, description: null },
    ];
    const nov = partnerPayoutStatement({ ...base, terms, rentals, maintenances, today: d("2027-01-02") });
    assert.equal(nov.vehicles[0].gross, 100); // 3 days ÷ 30
    assert.equal(nov.vehicles[0].maintenanceCost, 200);
    assert.equal(nov.vehicles[0].maintenanceShare, 220);
    assert.equal(nov.totals.payout, 0);
    assert.equal(nov.totals.carryOut, 120);
    const dec = partnerPayoutStatement({ ...base, terms, rentals, maintenances, month: 12, today: d("2027-01-02") });
    assert.equal(dec.totals.carryIn, 120);
    assert.equal(dec.totals.payout, 880);
  });

  it("flags a draft, a running month and the partner's costs that aren't computed", () => {
    const s = partnerPayoutStatement({
      ...base,
      terms: { ...fixedTerms, status: "DRAFT", costs: { ...fixedTerms.costs, insurance: "PARTNER" } },
    });
    assert.ok(s.warnings.some((w) => w.includes("rascunho")));
    assert.ok(s.warnings.some((w) => w.includes("correndo")));
    assert.ok(s.warnings.some((w) => w.includes("seguro")));
  });

  it("a month before the contract is empty", () => {
    const s = partnerPayoutStatement({ ...base, month: 10 });
    assert.equal(s.vehicles.length, 0);
    assert.equal(s.totals.payout, 0);
    assert.ok(s.warnings.some((w) => w.includes("anterior")));
  });
});

describe("partnerPayoutStatement — SHARE", () => {
  const rentals = [
    { id: "r", code: "LOC", customerName: "X", vehicleId: "v1", days: [], receipts: [{ paidAt: d("2026-11-20"), amount: 1000 }] },
  ];
  const maintenances = [{ id: "m", vehicleId: "v1", performedAt: d("2026-11-21"), cost: 100, payer: "COMPANY" as const, description: null }];

  it("investment on revenue: % of the rent received", () => {
    const s = partnerPayoutStatement({
      ...base,
      terms: { ...fixedTerms, payoutMode: "SHARE", shareBase: "REVENUE", sharePercent: 40 },
      rentals,
      maintenances,
    });
    assert.equal(s.totals.payout, 400);
  });

  it("investment on profit: % of the rent minus the maintenance", () => {
    const s = partnerPayoutStatement({
      ...base,
      terms: { ...fixedTerms, payoutMode: "SHARE", shareBase: "PROFIT", sharePercent: 40 },
      rentals,
      maintenances,
    });
    assert.equal(s.totals.payout, 360);
  });

  it("management: the rent minus the company's fee (fixed part pro rata of the days in contract)", () => {
    const s = partnerPayoutStatement({
      ...base,
      terms: { ...fixedTerms, type: "MANAGEMENT", payoutMode: "SHARE", adminFeePercent: 10, adminFeeFixed: 60 },
      rentals,
      maintenances,
    });
    // 18 days in contract (13–30) → 60 × 18/30 = 36; 10% of 1000 = 100.
    assert.equal(s.vehicles[0].fee, 136);
    assert.equal(s.totals.payout, 864);
  });
});

describe("períodos de cada locação", () => {
  it("o caso real do Daniel: pagos de 14/11 a 27/11; 28 a 30/11 previstos em novembro (vencem antes do repasse)", () => {
    const s = partnerPayoutStatement({
      ...base,
      today: d("2026-12-01"),
      rentals: [
        {
          id: "r1",
          code: "LOC-NZU81KKV",
          customerName: "Daniel",
          vehicleId: "v1",
          days: [
            ...days("2026-11-14", "2026-11-20", "PAID", "2026-11-19"),
            ...days("2026-11-21", "2026-11-27", "PAID", "2026-11-28"),
            ...days("2026-11-28", "2026-11-30", "UPCOMING").map((x) => ({ ...x, due: d("2026-12-02") })),
          ],
          receipts: [
            { paidAt: d("2026-11-19"), amount: 450 },
            { paidAt: d("2026-11-28"), amount: 450 },
          ],
        },
      ],
    });
    const r = s.vehicles[0].rentals[0];
    assert.equal(r.forecastDays, 3);
    assert.equal(r.paidDays, 14);
    // 17 rented days (14–30/11) = 566,67, covered by the R$ 900 received; minus 5%.
    assert.equal(s.totals.payout, 538.33);
    assert.deepEqual(
      r.periods.map((p) => [p.kind, p.from.toISOString().slice(0, 10), p.through.toISOString().slice(0, 10), p.days]),
      [
        ["PAID", "2026-11-14", "2026-11-27", 14],
        ["FORECAST", "2026-11-28", "2026-11-30", 3],
      ],
    );
    const text = partnerPayoutSummary(s, { code: "PAR-1", partnerName: "Italo" });
    assert.match(text, /Pagos: 14\/11 a 27\/11 \(14 dias\)/);
    assert.match(text, /28\/11 a 30\/11 \(3 dias, vence 02\/12\)/);
  });

  it("no mês corrente, cada cobrança que falta vira uma linha prevista (fora do total a repassar)", () => {
    // Weekly: the week due 09/12 is overdue on 10/12; 16/12 and 23/12 still to come; the last one is due in January.
    const weekly = (from: string, through: string, due: string, state: PayoutDay["state"], projected = false) =>
      days(from, through, state).map((x) => ({ ...x, due: d(due), ...(projected ? { projected: true } : {}) }));
    const s = partnerPayoutStatement({
      ...base,
      year: 2026,
      month: 12,
      today: d("2026-12-10"),
      rentals: [
        {
          id: "r1",
          code: "LOC",
          customerName: "Daniel",
          vehicleId: "v1",
          days: [
            ...days("2026-11-28", "2026-11-30", "PAID", "2026-12-02").map((x) => ({ ...x, due: d("2026-12-02") })),
            ...days("2026-12-01", "2026-12-04", "PAID", "2026-12-02").map((x) => ({ ...x, due: d("2026-12-02") })),
            ...weekly("2026-12-05", "2026-12-11", "2026-12-09", "OPEN"),
            ...weekly("2026-12-12", "2026-12-18", "2026-12-16", "UPCOMING", true),
            ...weekly("2026-12-19", "2026-12-25", "2026-12-23", "UPCOMING", true),
            ...weekly("2026-12-26", "2026-12-31", "2027-01-02", "UPCOMING", true),
          ],
          receipts: [],
        },
      ],
    });
    const r = s.vehicles[0].rentals[0];
    // Three charges still to come; the last one is due 02/01, before the payout (05/01).
    assert.deepEqual(
      r.periods.filter((p) => p.kind.startsWith("FORECAST") || p.kind === "UNPAID").map((p) => [p.kind, p.ref?.toISOString().slice(0, 10), p.days]),
      [
        ["UNPAID", "2026-12-09", 7],
        ["FORECAST", "2026-12-16", 7],
        ["FORECAST", "2026-12-23", 7],
        ["FORECAST", "2027-01-02", 6],
      ],
    );
    assert.equal(r.forecastDays, 20);
    // Projected days are not "rented" yet.
    assert.equal(r.rentedDays, 11);
    // The 02/12 payment is November's (paid before its payout day): nothing came in for December yet.
    assert.equal(s.totals.payout, 0);
  });

  it("separa os dias de outro mês pagos agora, os pagos depois e os em aberto, e um dia só diz \"1 dia\"", () => {
    const rentals = [
      {
        id: "r",
        code: "LOC",
        customerName: "X",
        vehicleId: "v1",
        days: [
          ...days("2026-11-28", "2026-11-30", "PAID", "2026-12-02"),
          ...days("2026-12-01", "2026-12-01", "PAID", "2026-12-02"),
          ...days("2026-12-02", "2026-12-03", "OPEN"),
        ],
        receipts: [],
      },
    ];
    const nov = partnerPayoutStatement({ ...base, rentals, today: d("2026-12-03") });
    assert.deepEqual(nov.vehicles[0].rentals[0].periods.map((p) => [p.kind, p.days]), [["PAID", 3]]);
    const dec = partnerPayoutStatement({ ...base, rentals, month: 12, today: d("2026-12-03") });
    const kinds = dec.vehicles[0].rentals[0].periods.map((p) => [p.kind, p.days]);
    assert.deepEqual(kinds, [["PAID", 1], ["UNPAID", 2]]);
    const text = partnerPayoutSummary(dec, { code: "PAR-1", partnerName: "Italo" });
    assert.match(text, /Pagos: 01\/12 \(1 dia\)/);
  });
});

describe("partnerPayoutSummary", () => {
  it("writes the month, each vehicle and the total", () => {
    const s = partnerPayoutStatement({
      ...base,
      rentals: [
        { id: "r", code: "LOC-1", customerName: "Daniel", vehicleId: "v1", days: days("2026-11-13", "2026-11-27", "PAID", "2026-11-19"), receipts: [{ paidAt: d("2026-11-19"), amount: 900 }] },
      ],
    });
    const text = partnerPayoutSummary(s, { code: "PAR-1", partnerName: "Italo" });
    assert.match(text, /Repasse de novembro de 2026 — Italo \(PAR-1\)/);
    assert.match(text, /LOC-1 · Daniel: 15 dia\(s\) pago\(s\)/);
    assert.match(text, /Total do repasse: R\$\s475,00/);
  });
});
