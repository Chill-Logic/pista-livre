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

describe("partnerPayoutStatement — FIXED (por dia, contrato 2.1/2.1.2)", () => {
  const noFee = { ...fixedTerms, adminFeePercent: 0 };
  const rental = (id: string, dayList: PayoutDay[]) => ({ id, code: `LOC-${id}`, customerName: id, vehicleId: "v1", days: dayList, receipts: [] });

  it("the Daniel case: 15 paid days of November = 1000 ÷ 30 × 15, minus 5%; the 3 still due are forecast", () => {
    const s = partnerPayoutStatement({
      ...base,
      rentals: [
        {
          ...rental("r1", [
            ...days("2026-11-13", "2026-11-20", "PAID", "2026-11-19"),
            ...days("2026-11-21", "2026-11-27", "PAID", "2026-11-28"),
            ...days("2026-11-28", "2026-11-30", "UPCOMING").map((x) => ({ ...x, due: d("2026-12-02") })),
          ]),
          receipts: [
            { paidAt: d("2026-11-19"), amount: 450 },
            { paidAt: d("2026-11-28"), amount: 450 },
          ],
        },
      ],
    });
    const v = s.vehicles[0];
    assert.equal(v.paidDays, 15);
    assert.equal(v.gross, 500);
    assert.equal(v.fee, 25);
    assert.equal(v.net, 475);
    assert.equal(v.received, 900);
    assert.equal(v.rentals[0].upcomingDays, 3);
    assert.equal(v.forecast, 95); // 3 days × 33,33 − 5%
    assert.equal(s.totals.payout, 475);
    assert.equal(s.partial, true);
  });

  it("paid after the payout day: the day enters the payout whose window has the payment, never lost", () => {
    const rentals = [
      rental("r", [
        ...days("2026-11-16", "2026-11-30", "PAID", "2026-12-15"), // November paid on 15/12
        ...days("2026-12-01", "2026-12-15", "PAID", "2026-12-15"),
      ]),
    ];
    const nov = partnerPayoutStatement({ ...base, terms: noFee, rentals, today: d("2026-12-20") });
    assert.equal(nov.vehicles[0].gross, 0);
    assert.equal(nov.vehicles[0].rentals[0].paidLaterDays, 15);
    const dec = partnerPayoutStatement({ ...base, terms: noFee, rentals, month: 12, today: d("2026-12-20") });
    assert.equal(dec.vehicles[0].latePaidDays, 15);
    assert.equal(dec.vehicles[0].gross, 983.87); // 500 of November + 15 × 1000 ÷ 31
  });

  it("the end of a rental paid by the payout day goes in; paid later, in the next payout", () => {
    const by = partnerPayoutStatement({
      ...base,
      terms: noFee,
      month: 12,
      today: d("2027-01-06"),
      rentals: [rental("r", days("2026-12-01", "2026-12-26", "PAID", "2027-01-05"))],
    });
    assert.equal(by.vehicles[0].gross, 838.71); // 26 × 1000 ÷ 31
    const rentals = [rental("r", days("2026-12-01", "2026-12-26", "PAID", "2027-01-10"))];
    const dec = partnerPayoutStatement({ ...base, terms: noFee, rentals, month: 12, today: d("2027-01-20") });
    assert.equal(dec.vehicles[0].gross, 0);
    const jan = partnerPayoutStatement({ ...base, terms: noFee, rentals, year: 2027, month: 1, today: d("2027-01-20") });
    assert.equal(jan.vehicles[0].gross, 838.71);
  });

  it("the next renter's money never pays the days the previous one owes; a day shared by two rentals counts once", () => {
    const s = partnerPayoutStatement({
      ...base,
      terms: noFee,
      month: 12,
      today: d("2027-01-06"),
      rentals: [
        rental("a", [...days("2026-12-01", "2026-12-14", "OPEN"), ...days("2026-12-15", "2026-12-15", "PAID", "2026-12-15")]),
        rental("b", days("2026-12-15", "2026-12-31", "PAID", "2026-12-16")),
      ],
    });
    assert.equal(s.vehicles[0].unpaidDays, 14);
    assert.equal(s.vehicles[0].gross, 548.39); // 17 days (15–31/12)
  });

  it("a discount the company gave counts as paid; a balance moved to debt, waived days and days outside the vehicle's window don't", () => {
    const s = partnerPayoutStatement({
      ...base,
      terms: noFee,
      vehicles: [{ ...base.vehicles[0], joinedAt: "2026-11-15" }],
      rentals: [
        rental("r", [
          ...days("2026-11-13", "2026-11-16", "PAID", "2026-11-16"), // 13–14 before joining
          ...days("2026-11-17", "2026-11-18", "PAID", "2026-11-18", true),
          ...days("2026-11-19", "2026-11-20", "WAIVED"),
          ...days("2026-11-21", "2026-11-22", "PAID", "2026-11-22", true).map((x) => ({ ...x, debtOnly: true })),
          ...days("2026-11-23", "2026-11-23", "OPEN"),
        ]),
      ],
    });
    const r = s.vehicles[0].rentals[0];
    assert.equal(r.paidDays, 4); // 15, 16, 17, 18
    assert.equal(r.waivedDays, 2);
    assert.equal(r.unpaidDays, 1);
    assert.equal(s.vehicles[0].contractDays, 16);
    assert.equal(s.vehicles[0].gross, 133.33);
  });

  it("a whole month paid by the payout day is the fixed amount, in a 31-day month too", () => {
    const s = partnerPayoutStatement({
      ...base,
      terms: noFee,
      month: 12,
      today: d("2027-01-05"),
      rentals: [rental("r", [...days("2026-12-01", "2026-12-15", "PAID", "2026-12-15"), ...days("2026-12-16", "2026-12-31", "PAID", "2027-01-05")])],
    });
    assert.equal(s.totals.payout, 1000);
    assert.equal(s.daysInMonth, 31);
  });

  it("the partner's expense comes off the payout whose window has the payment; above it, carries over", () => {
    const rentals = [rental("r", days("2026-11-13", "2027-01-31", "PAID", "2026-11-13"))];
    const expense = (id: string, paidAt: string, amount: number) => ({
      id,
      vehicleId: "v1",
      rentalId: null,
      rentalCode: null,
      customerName: null,
      description: "IPVA",
      amount,
      paidAt: d(paidAt),
    });
    const expenses = [expense("e1", "2027-01-03", 100), expense("e2", "2027-01-20", 1500)];
    const input = { ...base, terms: noFee, rentals, expenses, today: d("2027-02-10") };
    const dec = partnerPayoutStatement({ ...input, month: 12 });
    // 03/01 is in December's window (up to 05/01).
    assert.deepEqual(dec.vehicles[0].expenses?.map((e) => e.id), ["e1"]);
    assert.equal(dec.vehicles[0].net, 900);
    assert.equal(dec.totals.expenses, 100);
    const jan = partnerPayoutStatement({ ...input, year: 2027, month: 1 });
    assert.equal(jan.vehicles[0].expenseTotal, 1500);
    assert.equal(jan.totals.payout, 0);
    assert.equal(jan.totals.carryOut, 500);
    const text = partnerPayoutSummary(jan, { code: "PAR-1", partnerName: "Italo" });
    assert.match(text, /Despesa paga em 20\/01: IPVA/);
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
    // 14 paid days = 466,67, minus 5%.
    assert.equal(s.totals.payout, 443.33);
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
    // 01–04/12 paid on 02/12: December's own days.
    assert.equal(s.totals.payout, 122.58);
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
