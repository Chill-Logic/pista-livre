import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { partnerAccount, type AccountInput } from "@/core/partners/partner-account";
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
  it("uma cobrança mensal que pega dois meses vira UMA linha prevista, fora do total", () => {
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
    assert.equal(forecast[0].quantity, 30);
    assert.equal(forecast[0].detail, "LOC-1 · Cleiton · 16/11 a 15/12");
    assert.equal(forecast[0].unitValue, null); // 100,00/dia em novembro, 96,77 em dezembro
    assert.equal(forecast[0].amount, 2951.61); // 15 × 100 + 15 × 3000/31
    assert.equal(doc.summary.find((s) => s.label === "Recebido até hoje")?.amount, 0);
    assert.equal(doc.closingLabel, null);
  });
});

describe("extrato por cobrança", () => {
  it("cada cobrança vira uma linha: paga rende no mês, a vencer é previsto, a de janeiro só avisa", () => {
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
        ["29/12 a 04/01", "04/01", 450, "A vencer", null, false, "entra em janeiro"],
      ],
    );
    assert.match(doc.headline, /^Dezembro: R\$\s677,42 já recebidos/);
  });
});
