/**
 * The partner account and the monthly statement as the API returns them —
 * one place for the gestão routes, the partner area routes and the AI tools
 * (no `next/*`). The audience decides what the partner may not see.
 */
import { NotFoundError, ValidationError } from "@/core/shared/errors";
import { calendarPartsInBrasilia } from "@/core/shared/date";
import type { PartnerContract } from "@/core/partners/partner.entity";
import type { AccountMonth, PartnerAccount } from "@/core/partners/partner-account";
import { partnerPayoutSummary } from "@/core/partners/partner-payout";
import { container } from "@/infra/container";
import { PuppeteerHtmlPdf } from "@/infra/pdf/puppeteer-html-pdf.adapter";
import { loadPartnerAccount, payoutReceipts } from "@/infra/partners/partner-account-source";
import { expenseReceipts } from "@/infra/partners/partner-expense-source";
import { toDocumentDto } from "@/app/api/v1/document-dto";
import { maskCnpj, maskCpf } from "@/lib/masks";
import { PARTNER_CONTRACT_TYPE_LABELS } from "@/lib/labels";
import { ACCOUNT_STATUS_LABELS, partnerSafeStatement, partnerStatementDocument, type StatementAudience } from "./document";
import { PARTNER_STATEMENT_CSS, partnerStatementHtml } from "./pdf-html";

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** "2026-11" → {year, month}; null/empty = null. */
export function parseMonthParam(v: string | null | undefined): { year: number; month: number } | null {
  if (!v) return null;
  const m = /^(\d{4})-(\d{2})$/.exec(v);
  if (!m) throw new ValidationError("Mês inválido (use AAAA-MM)");
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (month < 1 || month > 12) throw new ValidationError("Mês inválido (use AAAA-MM)");
  return { year, month };
}

function tone(m: AccountMonth) {
  return m.status === "PAID" ? "success" : m.overdue ? "danger" : m.status === "OPEN" || m.status === "PARTIAL" ? "warning" : "neutral";
}

/** The account: totals, every month (newest first) and the payments with receipts. */
export async function accountView(contract: PartnerContract) {
  const account = await loadPartnerAccount(contract);
  const receipts = await payoutReceipts(account.payments.map((p) => p.id));
  return {
    contract: {
      id: contract.id,
      code: contract.code,
      status: contract.status,
      type: contract.type,
      typeLabel: PARTNER_CONTRACT_TYPE_LABELS[contract.type] ?? contract.type,
      payoutDay: contract.payoutDay,
      startDate: contract.startDate,
    },
    totals: account.totals,
    firstOpenMonth: account.firstOpenMonth,
    months: [...account.months].reverse().map((m) => ({
      key: `${m.year}-${String(m.month).padStart(2, "0")}`,
      year: m.year,
      month: m.month,
      label: m.monthLabel,
      status: m.status,
      statusLabel: ACCOUNT_STATUS_LABELS[m.status],
      tone: tone(m),
      payout: m.payout,
      runningPayout: m.status === "RUNNING" ? m.statement.totals.payout : null,
      /** Running month: what is still expected until it ends (not paid yet). */
      runningForecast: m.status === "RUNNING" ? (m.statement.totals.forecast ?? 0) : null,
      paid: m.paid,
      missing: m.missing,
      dueDate: day(m.dueDate),
      overdue: m.overdue,
      closed: m.closed,
      closedAt: m.closedAt,
      paidDays: m.statement.totals.paidDays + m.statement.totals.latePaidDays,
      vehicles: m.statement.vehicles.length,
    })),
    payments: [...account.payments].reverse().map((p) => ({
      id: p.id,
      paidAt: day(p.paidAt),
      amount: p.amount,
      reference: `${p.referenceYear}-${String(p.referenceMonth).padStart(2, "0")}`,
      referenceLabel: p.referenceLabel,
      notes: p.notes,
      notifiedAt: p.notifiedAt ?? null,
      allocations: p.allocations,
      credit: p.credit,
      closedMonths: p.closedMonths,
      documents: (receipts.get(p.id) ?? []).map(toDocumentDto),
    })),
  };
}

async function headerOf(contract: PartnerContract) {
  const [company, partner] = await Promise.all([container.company.getCurrent(), container.partners.getById(contract.partnerId)]);
  const doc = partner.document ? (partner.documentType === "CNPJ" ? maskCnpj(partner.document) : maskCpf(partner.document)) : null;
  return {
    partnerName: partner.name,
    header: {
      company: { name: company.legalName || company.tradeName, document: company.document ? maskCnpj(company.document) : null },
      partner: { name: partner.name, document: doc },
      contract: {
        code: contract.code,
        typeLabel: PARTNER_CONTRACT_TYPE_LABELS[contract.type] ?? contract.type,
        fixedPayout: contract.fixedPayout,
        adminFeePercent: contract.adminFeePercent,
      },
      today: new Date(),
      issuedAt: new Date(),
    },
  };
}

function pickMonth(account: PartnerAccount, wanted: { year: number; month: number } | null): AccountMonth {
  const months = account.months;
  if (!months.length) throw new NotFoundError("PartnerPayoutMonth", "none");
  if (!wanted) {
    // Default: the oldest open month, else the last ended one, else the running one.
    const now = calendarPartsInBrasilia();
    return (
      months.find((m) => m.status === "OPEN" || m.status === "PARTIAL") ??
      [...months].reverse().find((m) => m.status !== "RUNNING") ??
      months.find((m) => m.year === now.year && m.month === now.month) ??
      months[months.length - 1]
    );
  }
  const m = months.find((x) => x.year === wanted.year && x.month === wanted.month);
  if (!m) throw new NotFoundError("PartnerPayoutMonth", `${wanted.year}-${wanted.month}`);
  return m;
}

/** One month as the statement document (+ the plain text to copy). */
export async function monthView(contract: PartnerContract, wanted: { year: number; month: number } | null, audience: StatementAudience) {
  const account = await loadPartnerAccount(contract);
  const month = pickMonth(account, wanted);
  const { header, partnerName } = await headerOf(contract);
  const document = partnerStatementDocument(account, month, header, audience);
  const statement = audience === "partner" ? partnerSafeStatement(month.statement) : month.statement;
  const receipts = await payoutReceipts(month.allocations.map((a) => a.paymentId));
  const expenseIds = month.statement.vehicles.flatMap((v) => (v.expenses ?? []).map((e) => e.id));
  const expenseDocs = await expenseReceipts(expenseIds);
  const index = account.months.indexOf(month);
  const neighbour = (m: AccountMonth | undefined) => (m ? { key: `${m.year}-${String(m.month).padStart(2, "0")}`, label: m.monthLabel } : null);
  return {
    key: `${month.year}-${String(month.month).padStart(2, "0")}`,
    previous: neighbour(account.months[index - 1]),
    next: neighbour(account.months[index + 1]),
    document,
    receipts: month.allocations.map((a) => ({
      paymentId: a.paymentId,
      paidAt: day(a.paidAt),
      documents: (receipts.get(a.paymentId) ?? []).map(toDocumentDto),
    })),
    expenseReceipts: expenseIds.map((id) => ({ expenseId: id, documents: (expenseDocs.get(id) ?? []).map(toDocumentDto) })),
    summaryText: partnerPayoutSummary(statement, { code: contract.code, partnerName }),
  };
}

/** The month's statement as PDF bytes + file name. */
export async function monthPdf(contract: PartnerContract, wanted: { year: number; month: number } | null, audience: StatementAudience) {
  const view = await monthView(contract, wanted, audience);
  const html = partnerStatementHtml(view.document);
  const pdf = await new PuppeteerHtmlPdf().fromHtml(html, { title: `Extrato de repasse — ${view.document.month.label}`, css: PARTNER_STATEMENT_CSS, pageNumbers: true });
  const slug = view.document.partner.name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
  return { pdf, fileName: `extrato-repasse-${slug}-${contract.code.toLowerCase()}-${view.key}.pdf` };
}

export function pdfResponse({ pdf, fileName }: { pdf: Buffer; fileName: string }): Response {
  return new Response(new Uint8Array(pdf), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${fileName}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
