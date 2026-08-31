import ExcelJS from "exceljs";
import { auth } from "@/lib/auth";
import { container } from "@/infra/container";
import { PuppeteerHtmlPdf } from "@/infra/pdf/puppeteer-html-pdf.adapter";
import { formatCalendarDate, formatCurrency } from "@/lib/format";
import { transactionTypeLabel } from "@/lib/labels";
import {
  mergeStatements,
  applyOwnDescriptions,
  type EmittedPix,
  type StatementSource,
} from "@/lib/statement";
import type { AsaasTransaction } from "@/core/ports/payment-read.port";

const MAX_PAGES = 50; // safety cap: 50 × 100 = 5000 lines
const PAGE = 100;

type Format = "csv" | "pdf" | "xlsx";
type Source = "asaas" | "inter" | "consolidado";

/** YYYY-MM-DD (server runs UTC). */
function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

// Generic table model, so one set of generators serves every source.
interface Column {
  header: string;
  width: number;
  money?: boolean;
}
type Cell = string | number | null;

function fmtDate(date: string | null): string {
  return date ? formatCalendarDate(new Date(date)) : "";
}

/** Pull the whole Asaas statement for the period, paging up to the safety cap. */
async function fetchAllAsaas(
  startDate: string,
  finishDate: string,
): Promise<AsaasTransaction[]> {
  const all: AsaasTransaction[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const { items, hasMore } = await container.billing.listTransactions({
      offset: page * PAGE,
      limit: PAGE,
      startDate,
      finishDate,
    });
    all.push(...items);
    if (!hasMore) break;
  }
  return all;
}

function csvField(value: string | number | null): string {
  const s = value == null ? "" : String(value);
  return `"${s.replace(/"/g, '""')}"`;
}
function brMoney(n: number): string {
  return n.toFixed(2).replace(".", ",");
}

function toCsv(cols: Column[], rows: Cell[][]): string {
  const lines = [cols.map((c) => csvField(c.header)).join(";")];
  for (const r of rows) {
    lines.push(
      cols
        .map((c, i) => {
          const v = r[i];
          if (c.money) return csvField(typeof v === "number" ? brMoney(v) : "");
          return csvField(v == null ? "" : String(v));
        })
        .join(";"),
    );
  }
  return "﻿" + lines.join("\r\n"); // BOM for Excel (pt-BR)
}

async function toXlsx(cols: Column[], rows: Cell[][]): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Pista Livre";
  const ws = wb.addWorksheet("Extrato");
  ws.columns = cols.map((c) => ({
    header: c.header,
    key: c.header,
    width: c.width,
    style: c.money ? { numFmt: "R$ #,##0.00" } : {},
  }));
  ws.getRow(1).font = { bold: true };
  for (const r of rows) ws.addRow(r);
  const lastCol = String.fromCharCode(64 + cols.length);
  ws.autoFilter = { from: "A1", to: `${lastCol}1` };
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) =>
    c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : "&quot;",
  );
}

function toHtml(
  title: string,
  cols: Column[],
  rows: Cell[][],
  period: string,
): string {
  const head = cols.map((c) => `<th>${escapeHtml(c.header)}</th>`).join("");
  const body = rows
    .map((r) => {
      const tds = cols
        .map((c, i) => {
          const v = r[i];
          if (c.money) {
            if (typeof v !== "number") return `<td class="num">—</td>`;
            const cls = v < 0 ? "neg" : "pos";
            return `<td class="num ${cls}">${escapeHtml(formatCurrency(v))}</td>`;
          }
          return `<td>${escapeHtml(v == null ? "" : String(v))}</td>`;
        })
        .join("");
      return `<tr>${tds}</tr>`;
    })
    .join("");
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    * { font-family: Arial, sans-serif; }
    h1 { font-size: 18px; margin: 0 0 4px; }
    .sub { color: #666; font-size: 11px; margin: 0 0 16px; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; }
    th, td { padding: 6px 8px; border-bottom: 1px solid #ddd; text-align: left; }
    th { background: #f4f4f4; }
    .num { text-align: right; white-space: nowrap; }
    .neg { color: #b00020; }
    .pos { color: #0a7a3b; }
  </style></head><body>
    <h1>${escapeHtml(title)}</h1>
    <p class="sub">${period ? `Período: ${escapeHtml(period)} · ` : ""}Gerado em ${escapeHtml(formatCalendarDate(new Date()))} · ${rows.length} lançamento(s)</p>
    <table><thead><tr>${head}</tr></thead>
    <tbody>${body || `<tr><td colspan="${cols.length}">Nenhuma movimentação no período.</td></tr>`}</tbody></table>
  </body></html>`;
}

/** Build the (columns, rows) table for a source. */
async function buildTable(
  source: Source,
  start: string,
  end: string,
): Promise<{ title: string; cols: Column[]; rows: Cell[][] }> {
  if (source === "asaas") {
    const items = await fetchAllAsaas(start, end);
    const cols: Column[] = [
      { header: "Data", width: 14 },
      { header: "Descrição", width: 55 },
      { header: "Tipo", width: 22 },
      { header: "Valor", width: 16, money: true },
      { header: "Saldo", width: 16, money: true },
    ];
    const rows: Cell[][] = items.map((t) => [
      fmtDate(t.date),
      t.description ?? "",
      transactionTypeLabel(t.type),
      t.value,
      t.balance ?? null,
    ]);
    return { title: "Extrato — Asaas", cols, rows };
  }

  // consolidado: Asaas + Inter, tagging internal transfers + OUR descriptions.
  const [asaas, inter, company, transfers, reimbursements] = await Promise.all([
    fetchAllAsaas(start, end),
    container.bankReader.getStatement({ start, end }).then((s) => s.items),
    container.company.getCurrent(),
    container.transfers.listAll(),
    container.reimbursements.listAll(),
  ]);
  const emitted: EmittedPix[] = [
    ...transfers
      .filter((t) => t.externalTransferId)
      .map((t) => ({
        source: (t.sourceAccount === "ASAAS" ? "Asaas" : "Inter") as StatementSource,
        date: isoDate(t.createdAt),
        amount: t.amount,
        description: t.description,
      })),
    ...reimbursements
      .filter((r) => r.status === "APPROVED" || r.status === "PAID")
      .map((r) => ({
        source: "Inter" as StatementSource,
        date: isoDate(r.reviewedAt ?? r.createdAt),
        amount: r.amount,
        description: `Reembolso: ${r.reason}`,
      })),
  ];
  const merged = applyOwnDescriptions(
    mergeStatements(asaas, inter, company),
    emitted,
  );
  const cols: Column[] = [
    { header: "Origem", width: 12 },
    { header: "Data", width: 14 },
    { header: "Descrição", width: 55 },
    { header: "Valor", width: 16, money: true },
    { header: "Interna", width: 10 },
  ];
  const rows: Cell[][] = merged.map((r) => [
    r.source,
    fmtDate(r.date),
    r.description,
    r.amount,
    r.internal ? "Sim" : "",
  ]);
  return { title: "Extrato consolidado (gerencial)", cols, rows };
}

/**
 * Export the financial statement for a period. `fonte` selects the source:
 * `asaas` / `consolidado` support csv|pdf|xlsx; `inter` returns the bank's
 * OFFICIAL PDF (for the accountant, reconciles per account). Staff-only;
 * read-through — nothing stored.
 */
export async function GET(req: Request) {
  const session = await auth();
  if (!session?.user || session.user.kind === "customer") {
    return new Response("Unauthorized", { status: 401 });
  }

  const url = new URL(req.url);
  const today = new Date();
  const start =
    url.searchParams.get("inicio") ||
    isoDate(new Date(today.getTime() - 30 * 86400000));
  const end = url.searchParams.get("fim") || isoDate(today);
  const fonteParam = url.searchParams.get("fonte");
  const source: Source =
    fonteParam === "asaas" || fonteParam === "inter" ? fonteParam : "consolidado";
  const formatParam = url.searchParams.get("formato");
  const format: Format =
    formatParam === "pdf" || formatParam === "xlsx" ? formatParam : "csv";

  const period = `${start}_a_${end}`;

  // Inter: the bank's own PDF (format is always PDF).
  if (source === "inter") {
    try {
      const pdf = await container.bankReader.exportStatementPdf({ start, end });
      return new Response(new Uint8Array(pdf), {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="extrato-inter-${period}.pdf"`,
        },
      });
    } catch (e) {
      const msg =
        e instanceof Error ? e.message : "Falha ao exportar o extrato do Inter";
      return new Response(msg, { status: 502 });
    }
  }

  let table: { title: string; cols: Column[]; rows: Cell[][] };
  try {
    table = await buildTable(source, start, end);
  } catch {
    return new Response("Falha ao gerar o extrato", { status: 502 });
  }

  const base = `extrato-${source}-${period}`;

  if (format === "xlsx") {
    const buffer = await toXlsx(table.cols, table.rows);
    return new Response(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${base}.xlsx"`,
      },
    });
  }

  if (format === "pdf") {
    try {
      const pdf = await new PuppeteerHtmlPdf().fromHtml(
        toHtml(table.title, table.cols, table.rows, `${start} a ${end}`),
        { title: "Extrato" },
      );
      return new Response(new Uint8Array(pdf), {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${base}.pdf"`,
        },
      });
    } catch {
      return new Response("Falha ao gerar o PDF", { status: 502 });
    }
  }

  return new Response(toCsv(table.cols, table.rows), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${base}.csv"`,
    },
  });
}
