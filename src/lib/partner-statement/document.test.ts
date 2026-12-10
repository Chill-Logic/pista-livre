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
    { id: "r1", code: "LOC-1", customerName: "Cliente", vehicleId: "v1", days: [...days("2026-11-01", "2026-11-14", "PAID", "2026-11-14"), ...days("2026-11-15", "2026-11-30", "OPEN")], receipts: [{ paidAt: d("2026-11-14"), amount: 1400 }] },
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
    assert.equal(doc.summary.at(-1)?.amount, 1400); // só o que entrou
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

  it("teto do mês, menos o aluguel que não entrou: dá para conferir lendo", () => {
    const doc = partnerStatementDocument(account, nov, header, "partner");
    const [cap, missing] = doc.vehicles[0].lines.filter((l) => l.kind !== "INFO");
    assert.deepEqual([cap.description, cap.quantity, cap.unitValue, cap.amount], ["Teto de novembro", 30, 100, 3000]);
    assert.equal(missing.description, "Aluguel não recebido");
    assert.equal(missing.amount, -1600);
    assert.match(missing.detail ?? "", /^Recebido de 01\/11 a 05\/12: R\$\s1\.400,00 · entra quando o locatário pagar$/);
    assert.equal(doc.vehicles[0].subtotal, 1400);
  });
});

describe("previsto no extrato (cobrança a vencer)", () => {
  it("o caso do Cleiton: a mensal de R$ 1.800 que vence 15/12 cobre o teto de dezembro; a de 15/01 é do repasse seguinte", () => {
    const due = (from: string, through: string, start: string, on: string, extra: object = {}) =>
      days(from, through, "UPCOMING").map((x) => ({ ...x, cycleStart: d(start), due: d(on), ...extra }));
    const cyc = (start: string, end: string, due: string) => ({
      start: d(start), end: d(end), due: d(due), daily: false, amount: 1800, paid: 0, state: "UPCOMING" as const, paidAt: null,
    });
    const account = partnerAccount({
      ...input,
      terms: { ...terms, fixedPayout: 1000 },
      maintenances: [],
      rentals: [
        {
          id: "r1",
          code: "LOC-1",
          customerName: "Cleiton",
          vehicleId: "v1",
          days: [
            ...days("2026-11-01", "2026-11-15", "PAID", "2026-11-15"),
            ...due("2026-11-16", "2026-12-10", "2026-11-16", "2026-12-15"),
            ...due("2026-12-11", "2026-12-15", "2026-11-16", "2026-12-15", { projected: true }),
            ...due("2026-12-16", "2026-12-31", "2026-12-16", "2027-01-15", { projected: true }),
          ],
          receipts: [{ paidAt: d("2026-11-15"), amount: 1800 }], // a mensal anterior: paga novembro
          cycles: [cyc("2026-11-16", "2026-12-15", "2026-12-15"), cyc("2026-12-16", "2027-01-15", "2027-01-15")],
        },
      ],
    });
    const dec = account.months.find((m) => m.month === 12)!;
    const doc = partnerStatementDocument(account, dec, { ...header, contract: { ...header.contract, fixedPayout: 1000 } }, "staff");
    const rows = doc.vehicles[0].rentals[0].charges;
    assert.deepEqual(rows.map((r) => [r.period, r.due, r.situation, r.payout, r.forecast]), [["16/11 a 15/12", "15/12", "A vencer", 1800, true]]);
    assert.equal(doc.vehicles[0].forecast, 1000);
    assert.equal(doc.summary.find((s) => s.label === "Total previsto do mês")?.amount, 1000);
    assert.equal(doc.closingLabel, null);
  });
});

describe("extrato por cobrança", () => {
  it("cada cobrança vira uma linha: paga rende no mês, a vencer é previsto (até a que vence antes do repasse)", () => {
    // Weekly from 01/12, R$ 450/week; today 10/12: 01–07 paid on 07/12, 08–14 not due yet.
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
            ...tag(days("2026-12-01", "2026-12-07", "PAID", "2026-12-07"), "2026-12-01", "2026-12-07"),
            ...tag(days("2026-12-08", "2026-12-10", "UPCOMING"), "2026-12-08", "2026-12-14"),
            ...tag(days("2026-12-11", "2026-12-14", "UPCOMING"), "2026-12-08", "2026-12-14", { projected: true }),
            ...tag(days("2026-12-29", "2026-12-31", "UPCOMING"), "2026-12-29", "2027-01-04", { projected: true }),
          ],
          receipts: [{ paidAt: d("2026-12-07"), amount: 450 }],
          cycles: [
            cyc("2026-12-01", "2026-12-07", "2026-12-07", "PAID", "2026-12-07"),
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
        ["01/12 a 07/12", "07/12", 450, "Paga em 07/12", 450, false, null],
        ["08/12 a 14/12", "14/12", 450, "A vencer", 450, true, null],
        ["29/12 a 04/01", "04/01", 450, "A vencer", 450, true, null], // vence antes do repasse (05/01)
      ],
    );
    assert.match(doc.headline, /^Dezembro: R\$\s450,00 já recebidos/);
    assert.equal(doc.vehicles[0].forecast, 900);
  });
});

describe("pago depois do repasse", () => {
  it("a semana paga em 06/01 entra no repasse de janeiro, como falta de dezembro: sem ajuste", () => {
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
      receipts: [...weeks.map(([, , p]) => ({ paidAt: d(p), amount: 450 })), ...(lastPaid ? [{ paidAt: d("2027-01-06"), amount: 450 }] : [])],
      cycles: [
        ...weeks.map(([a, b, p]) => ({ start: d(a), end: d(b), due: d(b), daily: false, amount: 450, paid: 450, state: "PAID" as const, paidAt: d(p) })),
        { start: d("2026-12-29"), end: d("2027-01-04"), due: d("2027-01-04"), daily: false, amount: 450, paid: lastPaid ? 450 : 0, state: lastPaid ? ("PAID" as const) : ("OPEN" as const), paidAt: lastPaid ? d("2027-01-06") : null },
      ],
    });
    const base: AccountInput = { ...input, terms: { ...terms, fixedPayout: 1000, startDate: "2026-12-01" }, maintenances: [], rentals: [rental(false)], today: d("2027-01-05") };
    const before = partnerAccount(base);
    const plan = planPayment(before, { year: 2026, month: 12, amount: 1000, paidAt: d("2027-01-05"), today: d("2027-01-05") });
    const closing = { ...plan[0], paymentId: "p1", closedAt: d("2027-01-05") };
    assert.equal(closing.payout, 1000); // R$ 1.800 entraram até 05/01: teto cheio

    const after = partnerAccount({ ...base, rentals: [rental(true)], today: d("2027-01-10"), closings: [closing] });
    const jan = after.months.find((m) => m.year === 2027 && m.month === 1)!;
    const doc = partnerStatementDocument(after, jan, { ...header, contract: { ...header.contract, fixedPayout: 1000 } }, "partner");
    assert.equal(doc.adjustments.length, 0);
    assert.deepEqual(doc.vehicles[0].rentals[0].charges.map((r) => [r.period, r.situation, r.payout]), [["29/12 a 04/01", "Paga em 06/01", 450]]);
  });

  it("se o que entrou não cobriu o teto, a falta aparece no mês seguinte e é paga quando o dinheiro chega", () => {
    const account = partnerAccount({
      ...input,
      terms: { ...terms, fixedPayout: 1000, startDate: "2026-12-01" },
      maintenances: [],
      rentals: [
        {
          id: "r1",
          code: "LOC-1",
          customerName: "Daniel",
          vehicleId: "v1",
          days: days("2026-12-01", "2027-01-31", "PAID", "2026-12-02"),
          receipts: [
            { paidAt: d("2026-12-02"), amount: 600 },
            { paidAt: d("2027-01-20"), amount: 2000 },
          ],
        },
      ],
      today: d("2027-02-10"),
    });
    const [dec, jan] = account.months;
    assert.equal(dec.payout, 600);
    const doc = partnerStatementDocument(account, jan, { ...header, contract: { ...header.contract, fixedPayout: 1000 } }, "partner");
    const lines = doc.vehicles[0].lines.map((l) => [l.description.replace(/\u00a0/g, " "), l.amount]);
    assert.deepEqual(lines, [
      ["Teto de janeiro", 1000],
      ["Falta de meses anteriores", 400],
      ["Aluguel recebido de 06/01 a 05/02: R$ 2.000,00", null],
    ]);
    assert.equal(jan.payout, 1400);
  });
});
