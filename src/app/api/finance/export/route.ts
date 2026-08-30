import ExcelJS from "exceljs";
import { auth } from "@/lib/auth";
import { container } from "@/infra/container";
import { PuppeteerHtmlPdf } from "@/infra/pdf/puppeteer-html-pdf.adapter";
import { formatCalendarDate, formatCurrency } from "@/lib/format";
import { transactionTypeLabel } from "@/lib/labels";
import type { AsaasTransaction } from "@/core/ports/payment-read.port";

const MAX_PAGES = 50; // safety cap: 50 × 100 = 5000 lines
const PAGE = 100;

type Format = "csv" | "pdf" | "xlsx";

const HEADERS = ["Data", "Descrição", "Tipo", "Valor", "Saldo"] as const;

function fmtDate(t: AsaasTransaction): string {
  return t.date ? formatCalendarDate(new Date(t.date)) : "";
}

/** Pull the whole statement for the period, paging up to the safety cap. */
async function fetchAll(
  startDate?: string,
  finishDate?: string,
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

function toCsv(rows: AsaasTransaction[]): string {
  const lines = [HEADERS.map(csvField).join(";")];
  for (const t of rows) {
    lines.push(
      [
        csvField(fmtDate(t)),
        csvField(t.description ?? ""),
        csvField(transactionTypeLabel(t.type)),
        csvField(brMoney(t.value)),
        csvField(t.balance != null ? brMoney(t.balance) : ""),
      ].join(";"),
    );
  }
  return "﻿" + lines.join("\r\n"); // BOM for Excel (pt-BR)
}

async function toXlsx(rows: AsaasTransaction[]): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Pista Livre";
  const ws = wb.addWorksheet("Extrato");
  ws.columns = [
    { header: "Data", key: "data", width: 14 },
    { header: "Descrição", key: "descricao", width: 55 },
    { header: "Tipo", key: "tipo", width: 22 },
    { header: "Valor", key: "valor", width: 16, style: { numFmt: 'R$ #,##0.00' } },
    { header: "Saldo", key: "saldo", width: 16, style: { numFmt: 'R$ #,##0.00' } },
  ];
  ws.getRow(1).font = { bold: true };
  for (const t of rows) {
    ws.addRow({
      data: fmtDate(t),
      descricao: t.description ?? "",
      tipo: transactionTypeLabel(t.type),
      valor: t.value,
      saldo: t.balance ?? null,
    });
  }
  ws.autoFilter = { from: "A1", to: "E1" };
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) =>
    c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : "&quot;",
  );
}

function toHtml(rows: AsaasTransaction[], period: string): string {
  const body = rows
    .map((t) => {
      const neg = t.value < 0;
      return `<tr>
        <td>${escapeHtml(fmtDate(t))}</td>
        <td>${escapeHtml(t.description ?? "")}</td>
        <td>${escapeHtml(transactionTypeLabel(t.type))}</td>
        <td class="num ${neg ? "neg" : "pos"}">${escapeHtml(formatCurrency(t.value))}</td>
        <td class="num">${t.balance != null ? escapeHtml(formatCurrency(t.balance)) : "—"}</td>
      </tr>`;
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
    <h1>Extrato — Pista Livre</h1>
    <p class="sub">${period ? `Período: ${escapeHtml(period)} · ` : ""}Gerado em ${escapeHtml(formatCalendarDate(new Date()))} · ${rows.length} lançamento(s)</p>
    <table><thead><tr>${HEADERS.map((h) => `<th>${h}</th>`).join("")}</tr></thead>
    <tbody>${body || `<tr><td colspan="5">Nenhuma movimentação no período.</td></tr>`}</tbody></table>
  </body></html>`;
}

/**
 * Export the Asaas financial statement (extrato) for a period as CSV, PDF or
 * XLSX. Staff-only; pages through the provider up to a safety cap. Read-through —
 * nothing stored.
 */
export async function GET(req: Request) {
  const session = await auth();
  if (!session?.user || session.user.kind === "customer") {
    return new Response("Unauthorized", { status: 401 });
  }

  const url = new URL(req.url);
  const startDate = url.searchParams.get("inicio") || undefined;
  const finishDate = url.searchParams.get("fim") || undefined;
  const formatParam = url.searchParams.get("formato");
  const format: Format =
    formatParam === "pdf" || formatParam === "xlsx" ? formatParam : "csv";

  let rows: AsaasTransaction[];
  try {
    rows = await fetchAll(startDate, finishDate);
  } catch {
    return new Response("Falha ao gerar o extrato", { status: 502 });
  }

  const period = [startDate, finishDate].filter(Boolean).join("_");
  const base = `extrato-asaas${period ? `-${period}` : ""}`;

  if (format === "xlsx") {
    const buffer = await toXlsx(rows);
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
        toHtml(rows, [startDate, finishDate].filter(Boolean).join(" a ")),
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

  return new Response(toCsv(rows), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${base}.csv"`,
    },
  });
}
