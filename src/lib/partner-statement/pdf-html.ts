/**
 * The partner statement as HTML for the PDF — the same document model the
 * screen renders (document.ts). A dense, "statement" layout (owner's
 * reference: the Localiza rental statement): boxed header, one table per
 * vehicle (description · qty · value per unit · amount), the closing block on
 * the right, notes at the end. Pure (no I/O), so it can be checked without
 * Chromium.
 */
import type { PartnerStatementDocument, StatementChargeRow, StatementLine } from "./document";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const money = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const signed = (n: number) => (n < 0 ? `− ${money(-n)}` : money(n));

export const PARTNER_STATEMENT_CSS = `
@page { size: A4; margin: 14mm 12mm 16mm; }
body { font-family: Arial, Helvetica, sans-serif; font-size: 9pt; color: #1a1a1a; margin: 0; }
h1 { font-size: 13pt; margin: 0; letter-spacing: .2px; }
.top { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #E4141B; padding-bottom: 6px; margin-bottom: 8px; }
.top .co { text-align: right; font-size: 8pt; color: #555; }
.grid { display: grid; grid-template-columns: 1fr 1fr; border: 1px solid #bbb; margin-bottom: 10px; }
.grid div { padding: 3px 6px; border-bottom: 1px solid #e2e2e2; display: flex; gap: 6px; }
.grid div:nth-child(odd) { border-right: 1px solid #e2e2e2; }
.grid b { min-width: 92px; color: #555; font-weight: normal; }
.status { font-weight: bold; }
.status.success { color: #1d7a3a; } .status.warning { color: #a15c00; } .status.danger { color: #b3121a; }
.flag { border: 1px solid #a15c00; color: #a15c00; padding: 3px 6px; margin-bottom: 8px; font-size: 8.5pt; }
table { width: 100%; border-collapse: collapse; margin-bottom: 8px; }
/* A vehicle's block never splits across pages; the table itself may. */
tbody.vb, .sum, tr { break-inside: avoid; page-break-inside: avoid; }
th { text-align: left; font-size: 8pt; color: #555; font-weight: bold; border-bottom: 1px solid #1a1a1a; padding: 3px 4px; }
td { padding: 3px 4px; border-bottom: 1px solid #ececec; vertical-align: top; }
td.n, th.n { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
tr.vh td { background: #f3f3f3; font-weight: bold; border-bottom: 1px solid #bbb; }
tr.info td { color: #666; }
tr.forecast td { color: #666; font-style: italic; }
tr.sub td { font-weight: bold; border-bottom: 1px solid #1a1a1a; }
.detail { display: block; font-size: 7.5pt; color: #777; }
.deduct { color: #b3121a; }
.sum { width: 55%; margin-left: auto; }
.sum td.strong { font-weight: bold; font-size: 10pt; border-top: 1px solid #1a1a1a; }
.keep { break-inside: avoid; page-break-inside: avoid; }
h2 { break-after: avoid; page-break-after: avoid; }
h2 { font-size: 9.5pt; margin: 12px 0 4px; text-transform: uppercase; letter-spacing: .4px; color: #333; }
.notes { font-size: 7.5pt; color: #555; margin: 0; padding-left: 14px; }
.notes li { margin-bottom: 2px; }
.foot { margin-top: 10px; font-size: 7pt; color: #888; }
.headline { font-size: 11pt; font-weight: bold; margin: 2px 0 10px; }
tr.cu td { font-weight: bold; font-size: 8.5pt; padding-top: 6px; }
.tone-success { color: #1d7a3a; } .tone-warning { color: #a15c00; } .tone-danger { color: #b3121a; }
`;

/** Other lines (fee, maintenance, waived days; old frozen months: day runs) in the 5 columns. */
function lineRow(l: StatementLine): string {
  const desc = `${esc(l.description)}${l.detail ? `<span class="detail">${esc(l.detail)}</span>` : ""}`;
  const qty = l.quantity != null ? `${l.quantity}${l.unitLabel ? ` ${esc(l.unitLabel)}` : ""}` : "";
  const unit = l.unitValue != null ? `${money(l.unitValue)}/dia` : "";
  const amount = l.amount == null ? "" : l.kind === "FORECAST" ? money(l.amount) : `<span class="${l.amount < 0 ? "deduct" : ""}">${signed(l.amount)}</span>`;
  return `<tr class="${l.kind === "INFO" ? "info" : l.kind === "FORECAST" ? "forecast" : ""}"><td colspan="2">${desc}</td><td class="n">${qty}</td><td>${unit}</td><td class="n">${amount}</td></tr>`;
}

function chargeRow(c: StatementChargeRow): string {
  const payout = c.payout == null ? "" : money(c.payout);
  return `<tr class="${c.forecast ? "forecast" : ""}"><td>${esc(c.period)}</td><td>${c.due ?? ""}</td><td class="n">${money(c.amount)}</td><td><span class="tone-${c.tone}">${esc(c.situation)}</span></td><td class="n">${payout}${c.note ? `<span class="detail">${esc(c.note)}</span>` : ""}</td></tr>`;
}

export function partnerStatementHtml(doc: PartnerStatementDocument): string {
  const head = [
    ["Proprietário", doc.partner.name + (doc.partner.document ? ` · ${doc.partner.document}` : "")],
    ["Contrato", `${doc.contract.code} · ${doc.contract.typeLabel}`],
    ["Competência", `${doc.month.label} (${doc.month.periodLabel})`],
    ["Situação", `<span class="status ${doc.status.tone}">${esc(doc.status.label)}</span>${doc.status.detail ? ` · ${esc(doc.status.detail)}` : ""}`],
    ...(doc.closingLabel ? [["Fechamento", doc.closingLabel]] : []),
    ["Emitido em", doc.issuedAt],
  ];
  const vehicles = doc.vehicles
    .map(
      (v) => `
      <tbody class="vb"><tr class="vh"><td colspan="5">${esc(v.title)} · ${esc(v.plate)}<span class="detail">${esc(v.contractLabel)}</span></td></tr>
      ${v.rentals.map((g) => `<tr class="cu"><td colspan="5">${esc(g.customer)}</td></tr>${g.charges.map(chargeRow).join("")}`).join("")}
      ${v.lines.map(lineRow).join("")}
      <tr class="sub"><td colspan="4">Repasse do veículo${v.forecast ? `<span class="detail">+ ${money(v.forecast)} previsto</span>` : ""}</td><td class="n">${money(v.subtotal)}</td></tr></tbody>`,
    )
    .join("");
  const summary = doc.summary
    .map(
      (s) =>
        `<tr><td class="${s.strong ? "strong" : ""}">${esc(s.label)}${s.detail ? `<span class="detail">${esc(s.detail)}</span>` : ""}</td><td class="n ${s.strong ? "strong" : ""}">${signed(s.amount)}</td></tr>`,
    )
    .join("");
  const maint = doc.maintenances.length
    ? `<h2>Manutenções do mês</h2>
      <table><thead><tr><th>Data</th><th>Veículo</th><th>Serviço</th>${doc.audience === "staff" ? "<th>Quem pagou</th>" : ""}<th class="n">Valor</th></tr></thead><tbody>
      ${doc.maintenances
        .map(
          (m) =>
            `<tr><td>${m.date}</td><td>${esc(m.vehicle)}</td><td>${esc(m.description)}${m.counted ? '<span class="detail">Sai do repasse</span>' : ""}</td>${doc.audience === "staff" ? `<td>${esc(m.payerLabel ?? "")}</td>` : ""}<td class="n">${m.amount != null ? money(m.amount) : "—"}</td></tr>`,
        )
        .join("")}
      </tbody></table>`
    : "";

  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Extrato de repasse</title></head><body>
  <div class="top"><div><h1>Extrato de repasse ao proprietário</h1><div>${esc(doc.month.label)}</div></div>
  <div class="co">${esc(doc.company.name)}${doc.company.document ? `<br>CNPJ ${esc(doc.company.document)}` : ""}</div></div>
  ${doc.draft ? '<div class="flag">Contrato em rascunho: simulação.</div>' : ""}
  <div class="headline">${esc(doc.headline)}</div>
  <div class="grid">${head.map(([k, v]) => `<div><b>${k}</b><span>${k === "Situação" ? v : esc(v)}</span></div>`).join("")}</div>
  <h2>Demonstrativo por veículo</h2>
  <table><thead><tr><th>Cobrança</th><th>Vence</th><th class="n">Valor</th><th>Situação</th><th class="n">Recebido</th></tr></thead>
  ${vehicles || '<tbody><tr class="info"><td colspan="5">Nenhum veículo no contrato neste mês.</td></tr></tbody>'}</table>
  ${doc.adjustments
    .map(
      (a) => `<div class="keep"><h2>${esc(a.title)}</h2>
  <table><thead><tr><th>Cobrança</th><th>Veículo</th><th class="n">Valor</th></tr></thead><tbody>
  ${a.rows.map((r) => `<tr><td>${esc(r.customer)}${r.period ? ` · ${esc(r.period)}` : ""}${r.detail ? `<span class="detail">${esc(r.detail)}</span>` : ""}</td><td>${esc(r.vehicle ?? "")}</td><td class="n">${signed(r.amount)}</td></tr>`).join("")}
  <tr class="sub"><td colspan="2">Total do ajuste</td><td class="n">${signed(a.total)}</td></tr></tbody></table></div>`,
    )
    .join("")}
  <div class="keep"><h2>Resumo do mês</h2>
  <table class="sum"><tbody>${summary}</tbody></table></div>
  ${maint}
  <div class="keep"><h2>Observações</h2>
  <ul class="notes">${doc.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul></div>
  </body></html>`;
}
