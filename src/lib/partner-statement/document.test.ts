import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { partnerAccount, planPayment, type AccountInput } from "@/core/partners/partner-account";
import type { PayoutDay, PayoutTerms } from "@/core/partners/partner-payout";
import { partnerStatementDocument, type DocumentHeader } from "./document";
import { partnerStatementHtml } from "./pdf-html";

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

const input: AccountInput = {
  terms,
  vehicles: [{ vehicleId: "v1", label: "Factor", plate: "ABC1D23", joinedAt: "2026-11-01", leftAt: null }],
  rentals: [
    { id: "r1", code: "LOC-1", customerName: "Cliente", vehicleId: "v1", days: [...days("2026-11-01", "2026-11-14", "PAID", "2026-11-14"), ...days("2026-11-15", "2026-11-30", "OPEN")], receipts: [] },
  ],
  maintenances: [
    { id: "m1", vehicleId: "v1", performedAt: d("2026-11-10"), cost: 120, payer: "CUSTOMER_PENDING", description: "Troca de óleo" },
    { id: "m2", vehicleId: "v1", performedAt: d("2026-11-12"), cost: 30, payer: "CUSTOMER_REIMBURSED", description: "Lâmpada" },
    { id: "m3", vehicleId: "v1", performedAt: d("2026-11-20"), cost: 80, payer: "COMPANY", description: "Pneu" },
  ],
  today: d("2026-12-10"),
  closings: [],
  payments: [],
  payoutDay: 5,
  payoutFrequency: "MONTHLY",
};

const header: DocumentHeader = {
  company: { name: "Pista Livre", document: null },
  partner: { name: "Italo", document: null },
  contract: { code: "PAR-1", typeLabel: "Administração", fixedPayout: 3000, adminFeePercent: 0 },
  today: d("2026-12-10"),
  issuedAt: d("2026-12-10"),
};

describe("extrato do parceiro (documento)", () => {
  const account = partnerAccount(input);
  const nov = account.months[0];

  it("novembro sem pagamento: repasse em aberto, vencido no dia 5", () => {
    const doc = partnerStatementDocument(account, nov, header, "staff");
    assert.equal(doc.status.label, "Repasse em aberto");
    assert.equal(doc.status.detail, "Venceu em 05/12/2026");
    assert.equal(doc.summary.at(-1)?.label, "Saldo em aberto");
    assert.equal(doc.summary.at(-1)?.amount, 1400); // 3000 ÷ 30 × 14
  });

  it("o parceiro vê TODAS as manutenções, sem quem pagou nem reembolso", () => {
    const doc = partnerStatementDocument(account, nov, header, "partner");
    assert.equal(doc.maintenances.length, 3);
    assert.ok(doc.maintenances.every((m) => m.payerLabel === null));
    const html = partnerStatementHtml(doc);
    assert.doesNotMatch(html, /reembols/i);
    assert.doesNotMatch(html, /Quem pagou/);
  });

  it("a equipe vê quem pagou", () => {
    const doc = partnerStatementDocument(account, nov, header, "staff");
    assert.deepEqual(doc.maintenances.map((m) => m.payerLabel), ["Locatário, reembolso em análise", "Locatário, reembolsado pela empresa", "Empresa"]);
  });

  it("linha dos dias pagos: 14 dias × R$ 100", () => {
    const doc = partnerStatementDocument(account, nov, header, "partner");
    const earn = doc.vehicles[0].lines.find((l) => l.kind === "EARN")!;
    assert.equal(earn.quantity, 14);
    assert.equal(earn.unitValue, 100);
    assert.equal(earn.amount, 1400);
  });
});

describe("previsto no extrato (cobrança a vencer)", () => {
  it("uma cobrança mensal que pega dois meses: em dezembro, só os dias de dezembro, previstos e fora do total", () => {
    // Monthly, postpaid: 16/11–15/12 due 15/12 (the Cleiton case); today 10/12.
    const due = (from: string, through: string, on: string) =>
      days(from, through, "UPCOMING").map((x) => ({ ...x, due: d(on) }));
    const account = partnerAccount({
      ...input,
      maintenances: [],
      rentals: [
        {
          id: "r1",
          code: "LOC-1",
          customerName: "Cleiton",
          vehicleId: "v1",
          days: [
            ...days("2026-11-01", "2026-11-15", "PAID", "2026-11-15"),
            ...due("2026-11-16", "2026-12-10", "2026-12-15"),
            ...due("2026-12-11", "2026-12-15", "2026-12-15").map((x) => ({ ...x, projected: true })),
          ],
          receipts: [],
        },
      ],
    });
    const dec = account.months.find((m) => m.month === 12)!;
    const doc = partnerStatementDocument(account, dec, header, "staff");
    const forecast = doc.vehicles[0].lines.filter((l) => l.kind === "FORECAST");
    assert.equal(forecast.length, 1);
    assert.equal(forecast[0].description, "Previsto · vence 15/12");
    assert.equal(forecast[0].quantity, 15); // 01 a 15/12: os de novembro contam em novembro
    assert.equal(forecast[0].amount, 1451.61); // 15 × 3000/31
    assert.equal(doc.summary.find((s) => s.label === "Recebido até hoje")?.amount, 0);
    assert.equal(doc.closingLabel, null);
  });
});

describe("extrato por cobrança", () => {
  it("cada cobrança vira uma linha: paga rende no mês, a vencer é previsto (até a que vence antes do repasse)", () => {
    // Weekly from 01/12, R$ 450/week; today 10/12: 01–07 paid on 02/12, 08–14 not due yet.
    const cyc = (start: string, end: string, due: string, state: "PAID" | "UPCOMING", paidAt: string | null) => ({
      start: d(start), end: d(end), due: d(due), daily: false, amount: 450, paid: state === "PAID" ? 450 : 0, state, paidAt: paidAt ? d(paidAt) : null,
    });
    const tag = (list: ReturnType<typeof days>, start: string, due: string, extra: object = {}) =>
      list.map((x) => ({ ...x, cycleStart: d(start), due: d(due), ...extra }));
    const account = partnerAccount({
      ...input,
      maintenances: [],
      rentals: [
        {
          id: "r1",
          code: "LOC-1",
          customerName: "Carlos",
          vehicleId: "v1",
          days: [
            ...tag(days("2026-12-01", "2026-12-07", "PAID", "2026-12-02"), "2026-12-01", "2026-12-07"),
            ...tag(days("2026-12-08", "2026-12-10", "UPCOMING"), "2026-12-08", "2026-12-14"),
            ...tag(days("2026-12-11", "2026-12-14", "UPCOMING"), "2026-12-08", "2026-12-14", { projected: true }),
            ...tag(days("2026-12-29", "2026-12-31", "UPCOMING"), "2026-12-29", "2027-01-04", { projected: true }),
          ],
          receipts: [{ paidAt: d("2026-12-02"), amount: 450 }],
          cycles: [
            cyc("2026-12-01", "2026-12-07", "2026-12-07", "PAID", "2026-12-02"),
            cyc("2026-12-08", "2026-12-14", "2026-12-14", "UPCOMING", null),
            cyc("2026-12-29", "2027-01-04", "2027-01-04", "UPCOMING", null),
          ],
        },
      ],
    });
    const dec = account.months.find((m) => m.month === 12)!;
    const doc = partnerStatementDocument(account, dec, header, "partner");
    const rows = doc.vehicles[0].rentals[0].charges;
    assert.equal(doc.vehicles[0].rentals[0].customer, "Carlos");
    assert.deepEqual(
      rows.map((r) => [r.period, r.due, r.amount, r.situation, r.payout, r.forecast, r.note]),
      [
        ["01/12 a 07/12", "07/12", 450, "Paga em 02/12", 677.42, false, null], // 7 × 3000/31
        ["08/12 a 14/12", "14/12", 450, "A vencer", 677.42, true, "previsto"],
        ["29/12 a 04/01", "04/01", 450, "A vencer", 290.32, true, "previsto · 3 de 7 dias"], // 3 dias de dezembro; vence antes do repasse (05/01)
      ],
    );
    assert.match(doc.headline, /^Dezembro: R\$\s677,42 já recebidos/);
  });
});

describe("ajuste de mês já pago", () => {
  it("a semana paga depois do repasse vira uma linha do ajuste: quem, qual cobrança, quando pagou, quantos dias", () => {
    // Weekly from 01/12; the last week (29/12–04/01) is paid only on 06/01, after December's payout (05/01).
    const weeks = [
      ["2026-12-01", "2026-12-07", "2026-12-02"],
      ["2026-12-08", "2026-12-14", "2026-12-09"],
      ["2026-12-15", "2026-12-21", "2026-12-16"],
      ["2026-12-22", "2026-12-28", "2026-12-23"],
    ];
    const rental = (lastPaid: boolean) => ({
      id: "r1",
      code: "LOC-1",
      customerName: "Daniel",
      vehicleId: "v1",
      days: [
        ...weeks.flatMap(([a, b, p]) => days(a, b, "PAID", p).map((x) => ({ ...x, cycleStart: d(a) }))),
        ...days("2026-12-29", "2026-12-31", lastPaid ? "PAID" : "OPEN", lastPaid ? "2027-01-06" : undefined).map((x) => ({ ...x, cycleStart: d("2026-12-29"), due: d("2027-01-04") })),
      ],
      receipts: [],
      cycles: [
        ...weeks.map(([a, b, p]) => ({ start: d(a), end: d(b), due: d(b), daily: false, amount: 450, paid: 450, state: "PAID" as const, paidAt: d(p) })),
        { start: d("2026-12-29"), end: d("2027-01-04"), due: d("2027-01-04"), daily: false, amount: 450, paid: lastPaid ? 450 : 0, state: lastPaid ? ("PAID" as const) : ("OPEN" as const), paidAt: lastPaid ? d("2027-01-06") : null },
      ],
    });
    const base: AccountInput = { ...input, terms: { ...terms, startDate: "2026-12-01" }, maintenances: [], rentals: [rental(false)], today: d("2027-01-05") };
    const before = partnerAccount(base);
    const plan = planPayment(before, { year: 2026, month: 12, amount: 2709.68, paidAt: d("2027-01-05"), today: d("2027-01-05") });
    const closing = { ...plan[0], paymentId: "p1", closedAt: d("2027-01-05") };
    assert.equal(closing.payout, 2709.68); // 28 dias × 3000/31

    const after = partnerAccount({ ...base, rentals: [rental(true)], today: d("2027-01-10"), closings: [closing] });
    const jan = after.months.find((m) => m.year === 2027 && m.month === 1)!;
    const doc = partnerStatementDocument(after, jan, header, "partner");
    assert.equal(doc.adjustments.length, 1);
    assert.equal(doc.adjustments[0].title, "Ajuste de dezembro de 2026");
    assert.deepEqual(doc.adjustments[0].rows, [
      { customer: "Daniel", period: "29/12 a 04/01", vehicle: "Factor · ABC1D23", detail: "Paga em 06/01 · 3 dias de dezembro", amount: 290.32 },
    ]);
    assert.equal(doc.adjustments[0].total, 290.32);
    assert.equal(doc.summary.find((l) => l.label === "Ajuste de dezembro de 2026")?.detail, "1 cobrança paga depois do repasse");
  });
});
