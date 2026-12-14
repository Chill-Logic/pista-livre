import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Payment } from "../payments/payment.entity";
import type { Rental } from "../rentals/rental.entity";
import { buildRentStatement } from "../rentals/rent-statement";
import { paidAhead, payoutRentalFacts } from "./partner-payout-rental";
import { partnerPayoutStatement, type PayoutTerms } from "./partner-payout";

const day = (d: string) => new Date(`${d}T00:00:00Z`);

// Caso do Cleiton (12/12/2026): mensal de R$ 1.800 desde 16/11, vence no fim
// do ciclo (15/12) e foi paga em 12/12, antes de vencer.
const rental = {
  id: "r1",
  code: "LOC-C59FGOHL",
  customer: { name: "CLEITON" },
  vehicle: { id: "v1" },
  status: "ACTIVE",
  startDate: day("2026-11-16"),
  endDate: null,
  handoverAt: day("2026-11-16"),
  rate: 1800,
  ratePeriod: "MONTHLY",
  rentBillingTiming: "CYCLE_END",
  billingSkipWeekdays: [],
  billingWaivedDays: [],
  rentCredits: [],
  rateSegments: [],
  rentReconcileFrom: day("2026-11-16"),
} as unknown as Rental;

const charge = (p: Partial<Payment>): Payment =>
  ({
    id: Math.random().toString(36),
    rentalId: "r1",
    purpose: "RENT",
    status: "PENDING",
    amount: 1800,
    paidValue: null,
    paidAt: null,
    referenceDate: null,
    settledByReceipt: false,
    ...p,
  }) as unknown as Payment;

const today = day("2026-12-12");

describe("repasse: aluguel pago antes de vencer", () => {
  it("o extrato do cliente deixa o mês em curso como a vencer (o pagamento ainda não entra)", () => {
    const paid = charge({ dueDate: day("2026-12-15"), status: "RECEIVED", paidValue: 1800, paidAt: day("2026-12-12") });
    const s = buildRentStatement({ rental, charges: [paid], today })!;
    assert.ok(s.days.every((d) => d.state === "UPCOMING"));
    assert.equal(s.payments.length, 0);
  });

  it("o mês pago em 12/12 conta como pago no repasse, dia a dia e na cobrança", () => {
    const paid = charge({ dueDate: day("2026-12-15"), status: "RECEIVED", paidValue: 1800, paidAt: day("2026-12-12") });
    const s = buildRentStatement({ rental, charges: [paid], today })!;
    const ahead = paidAhead(rental, [paid], [], s, [], today)!;
    assert.ok(ahead);
    const notDue = s.days.filter((d) => d.state === "UPCOMING");
    for (const d of notDue) {
      const early = ahead.days.get(d.date.getTime());
      assert.equal(early?.state, "PAID", `dia ${d.date.toISOString().slice(0, 10)}`);
      assert.equal(early?.paidOn?.getTime(), day("2026-12-12").getTime());
    }
    const cycle = ahead.cycles.get(day("2026-11-16").getTime());
    assert.equal(cycle?.state, "PAID");
  });

  it("sem pagamento, nada muda", () => {
    const open = charge({ dueDate: day("2026-12-15") });
    const s = buildRentStatement({ rental, charges: [open], today })!;
    assert.equal(paidAhead(rental, [open], [], s, [], today), null);
  });

  it("pago em parte antes de vencer: só os dias que o dinheiro cobre", () => {
    const part = charge({ dueDate: day("2026-12-15"), status: "RECEIVED", paidValue: 900, paidAt: day("2026-12-12") });
    const s = buildRentStatement({ rental, charges: [part], today })!;
    const ahead = paidAhead(rental, [part], [], s, [], today)!;
    const paidDays = [...ahead.days.values()].length;
    assert.ok(paidDays > 0 && paidDays < s.days.filter((d) => d.state === "UPCOMING").length);
    assert.equal(ahead.cycles.get(day("2026-11-16").getTime())?.state, "PARTIAL");
  });
});

describe("extrato do repasse de dezembro com o mês pago adiantado", () => {
  const terms: PayoutTerms = {
    type: "MANAGEMENT",
    status: "DRAFT",
    payoutMode: "FIXED",
    fixedPayout: 1000,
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
  const statement = (charges: Payment[]) =>
    partnerPayoutStatement({
      terms,
      vehicles: [{ vehicleId: "v1", label: "Yamaha Factor 150 2026", plate: "VBU0F33", joinedAt: "2026-11-01", leftAt: null }],
      rentals: [payoutRentalFacts({ rental, charges, receipts: [], today })!],
      maintenances: [],
      year: 2026,
      month: 12,
      today,
    });

  it("paga em 12/12: a cobrança sai como paga e o repasse conta (não é mais previsto)", () => {
    const paid = charge({ dueDate: day("2026-12-15"), status: "RECEIVED", paidValue: 1800, paidAt: day("2026-12-12") });
    const s = statement([paid]);
    const line = s.vehicles[0].rentals[0];
    const first = line.charges?.find((c) => c.start.getTime() === day("2026-11-16").getTime());
    assert.equal(first?.state, "PAID");
    assert.equal(first?.paidAt?.getTime(), day("2026-12-12").getTime());
    assert.equal(s.vehicles[0].gross, 983.87); // 15 × 1000 ÷ 30 + 15 × 1000 ÷ 31
    assert.equal(line.received, 1800);
  });

  it("sem pagar, segue previsto e a vencer", () => {
    const s = statement([charge({ dueDate: day("2026-12-15") })]);
    const first = s.vehicles[0].rentals[0].charges?.find((c) => c.start.getTime() === day("2026-11-16").getTime());
    assert.equal(first?.state, "UPCOMING");
    assert.equal(s.vehicles[0].gross, 0);
  });
});

// LOC-ELEDGQ6M (14/12/2026): mensal de R$ 1.800 desde 08/12, sem nenhuma
// cobrança; virou semanal de R$ 450 vencendo toda segunda a partir de 08/12.
describe("repasse: mensal sem cobrança que virou semanal", () => {
  const switched = {
    ...rental,
    id: "r2",
    code: "LOC-ELEDGQ6M",
    startDate: day("2026-12-07"),
    handoverAt: day("2026-12-07"),
    rentReconcileFrom: null,
    rateSegments: [
      { from: "2026-12-07", rate: 1800, ratePeriod: "MONTHLY", debtShare: 0, debtSharePeriod: "WEEKLY" },
      { from: "2026-12-08", rate: 450, ratePeriod: "WEEKLY", debtShare: 0, debtSharePeriod: "WEEKLY", restart: true },
    ],
  } as unknown as Rental;
  const monday = day("2026-12-14");
  const week = (p: Partial<Payment>) => charge({ rentalId: "r2", amount: 450, dueDate: monday, ...p });
  const iso = (d: Date) => d.toISOString().slice(0, 10);

  it("as cobranças do mês são as semanas de segunda: 08–14, 15–21, 22–28", () => {
    const facts = payoutRentalFacts({ rental: switched, charges: [week({})], receipts: [], today: monday })!;
    assert.deepEqual(
      facts.cycles!.slice(0, 3).map((c) => [iso(c.start), iso(c.end), iso(c.due), c.amount]),
      [
        ["2026-12-08", "2026-12-14", "2026-12-14", 450],
        ["2026-12-15", "2026-12-21", "2026-12-21", 450],
        ["2026-12-22", "2026-12-28", "2026-12-28", 450],
      ],
    );
    // Nenhum dia desde a retirada fica fora do repasse.
    assert.equal(iso(facts.days[0].date), "2026-12-08");
  });

  it("paga hoje: a semana 08–14 entra como paga, dia a dia", () => {
    const paid = week({ status: "RECEIVED", paidValue: 450, paidAt: monday });
    const facts = payoutRentalFacts({ rental: switched, charges: [paid], receipts: [], today: monday })!;
    assert.equal(facts.cycles![0].state, "PAID");
    const firstWeek = facts.days.filter((d) => iso(d.date) <= "2026-12-14");
    assert.equal(firstWeek.length, 7);
    assert.ok(firstWeek.every((d) => d.state === "PAID"));
    assert.deepEqual(facts.receipts, [{ paidAt: monday, amount: 450 }]);
  });

  it("vence hoje e não foi paga: a vencer, não em atraso", () => {
    const facts = payoutRentalFacts({ rental: switched, charges: [week({})], receipts: [], today: monday })!;
    assert.equal(facts.cycles![0].state, "UPCOMING");
    const firstWeek = facts.days.filter((d) => iso(d.date) <= "2026-12-14");
    assert.ok(firstWeek.every((d) => d.state === "UPCOMING"));
  });

  it("no dia seguinte sem pagar, aí sim em atraso", () => {
    const tuesday = day("2026-12-15");
    const facts = payoutRentalFacts({ rental: switched, charges: [week({})], receipts: [], today: tuesday })!;
    assert.equal(facts.cycles![0].state, "OPEN");
    assert.ok(facts.days.filter((d) => iso(d.date) <= "2026-12-14").every((d) => d.state === "OPEN"));
  });
});
