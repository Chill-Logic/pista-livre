import type { DailyRentStatement, StatementDay } from "./rent-statement";

export interface RentStatementReportModel {
  customerName: string;
  vehicleLabel: string;
  plate: string;
  generatedAtLabel: string;
  statement: DailyRentStatement;
}

const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const brl = (v: number) => BRL.format(v);
const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) =>
    c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : "&quot;",
  );
/** dd/mm de uma data de calendário (UTC). */
const ddmm = (d: Date) =>
  d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "UTC" });

const MONTHS = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];
const WEEKDAYS = ["D", "S", "T", "Q", "Q", "S", "S"];

const MARK: Record<StatementDay["state"], string> = {
  PAID: "✓",
  PARTIAL: "◐",
  OPEN: "✗",
  WAIVED: "–",
  OFF: "",
};

/**
 * Quem lê é o locatário, pelo celular, muitas vezes com pouca leitura: então
 * um número grande, um calendário colorido e a lista dos pix. Nada de
 * parágrafo. Cores do brand: verde de sucesso, vermelho FECHADO de erro (nunca
 * o vermelho de ação) e cinza para o que não cobra.
 */
export const RENT_STATEMENT_CSS = `
  body { font-size: 12pt; line-height: 1.35; color: #18181B; }
  .pl-logo { text-align: left; margin: 0 0 12pt; }
  .pl-logo img { height: 34px; }
  .who { margin-bottom: 14pt; }
  .who .name { font-size: 17pt; font-weight: bold; }
  .who .sub { color: #52525B; font-size: 11pt; }

  .hero { border-radius: 8pt; padding: 14pt 16pt; margin-bottom: 18pt; }
  .hero.owe { background: #FEE4E2; color: #B42318; }
  .hero.ok { background: #DCFCE7; color: #166534; }
  .hero .k { font-size: 11pt; font-weight: bold; letter-spacing: 0.6pt; }
  .hero .v { font-size: 30pt; font-weight: bold; margin: 2pt 0; }
  .hero .s { font-size: 12pt; }

  .month { break-inside: avoid; margin-bottom: 14pt; }
  .month h2 { font-size: 12pt; margin: 0 0 6pt; letter-spacing: 0.6pt; text-transform: uppercase; }
  .cal { width: 100%; border-collapse: separate; border-spacing: 3pt; table-layout: fixed; }
  .cal th { font-size: 9pt; color: #52525B; font-weight: normal; padding: 0; }
  .cal td { height: 34pt; border-radius: 5pt; text-align: center; vertical-align: middle; padding: 0; }
  .cal .n { font-size: 11pt; font-weight: bold; }
  .cal .m { font-size: 11pt; display: block; line-height: 1; }
  .d-PAID { background: #DCFCE7; color: #166534; }
  .d-PARTIAL, .d-OPEN { background: #FEE4E2; color: #B42318; }
  .d-WAIVED { background: #F4F4F5; color: #52525B; }
  .d-OFF { color: #A1A1AA; }

  .legend { display: flex; flex-wrap: wrap; gap: 6pt 14pt; margin: 0 0 18pt; font-size: 11pt; }
  .legend span.sw { display: inline-block; width: 16pt; text-align: center; border-radius: 3pt; margin-right: 4pt; }

  h3 { font-size: 12pt; margin: 0 0 6pt; letter-spacing: 0.6pt; text-transform: uppercase; }
  table.pix { width: 100%; border-collapse: collapse; font-size: 12pt; }
  table.pix td { padding: 5pt 4pt; border-bottom: 0.5pt solid #E4E4E7; }
  table.pix td.num { text-align: right; }
  table.pix tr.total td { font-weight: bold; border-bottom: none; border-top: 1.5pt solid #18181B; }
`;

function monthBlocks(days: StatementDay[]): string {
  const byMonth = new Map<string, StatementDay[]>();
  for (const d of days) {
    const key = `${d.date.getUTCFullYear()}-${d.date.getUTCMonth()}`;
    byMonth.set(key, [...(byMonth.get(key) ?? []), d]);
  }

  return [...byMonth.values()]
    .map((list) => {
      const first = list[0].date;
      const year = first.getUTCFullYear();
      const month = first.getUTCMonth();
      const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
      const byDay = new Map(list.map((d) => [d.date.getUTCDate(), d]));

      // Mês inteiro em semanas; dia fora do período fica em branco.
      const cells: string[] = [];
      for (let i = 0; i < new Date(Date.UTC(year, month, 1)).getUTCDay(); i += 1) {
        cells.push("<td></td>");
      }
      for (let n = 1; n <= lastDay; n += 1) {
        const d = byDay.get(n);
        cells.push(
          d
            ? `<td class="d-${d.state}"><span class="n">${n}</span><span class="m">${MARK[d.state]}</span></td>`
            : "<td></td>",
        );
      }
      while (cells.length % 7) cells.push("<td></td>");

      const rows: string[] = [];
      for (let i = 0; i < cells.length; i += 7) {
        rows.push(`<tr>${cells.slice(i, i + 7).join("")}</tr>`);
      }
      // Semana inteira sem nenhum dia do período não aparece.
      const visible = rows.filter((r) => r.includes("class=\"d-"));

      return `<div class="month">
        <h2>${MONTHS[month]} ${year}</h2>
        <table class="cal">
          <tr>${WEEKDAYS.map((w) => `<th>${w}</th>`).join("")}</tr>
          ${visible.join("")}
        </table>
      </div>`;
    })
    .join("");
}

function legend(days: StatementDay[]): string {
  const has = (s: StatementDay["state"]) => days.some((d) => d.state === s);
  const waivedReasons = [
    ...new Set(
      days.filter((d) => d.state === "WAIVED" && d.reason).map((d) => d.reason as string),
    ),
  ];
  const items = [
    has("PAID") ? ["PAID", "Pago"] : null,
    has("WAIVED")
      ? [
          "WAIVED",
          waivedReasons.length === 1
            ? `Abonado (${esc(waivedReasons[0])})`
            : "Abonado",
        ]
      : null,
    has("PARTIAL") ? ["PARTIAL", "Pago em parte"] : null,
    has("OPEN") ? ["OPEN", "Falta pagar"] : null,
  ].filter((i): i is string[] => i !== null);

  return `<div class="legend">${items
    .map(
      ([state, label]) =>
        `<div><span class="sw d-${state}">${MARK[state as StatementDay["state"]]}</span>${label}</div>`,
    )
    .join("")}</div>`;
}

export function renderRentStatementHtml(m: RentStatementReportModel): string {
  const s = m.statement;
  const owes = s.balance > 0;

  const hero = owes
    ? `<div class="hero owe">
        <div class="k">FALTA PAGAR</div>
        <div class="v">${brl(s.balance)}</div>
        <div class="s">${s.openDays} ${s.openDays === 1 ? "diária" : "diárias"}${
          s.openFrom ? ` · desde ${ddmm(s.openFrom)}` : ""
        }</div>
      </div>`
    : `<div class="hero ok">
        <div class="k">TUDO EM DIA ✓</div>
        ${s.paidThrough ? `<div class="s">Pago até ${ddmm(s.paidThrough)}</div>` : ""}
        ${s.credit > 0 ? `<div class="s">Crédito de ${brl(s.credit)}</div>` : ""}
      </div>`;

  const pixRows = s.payments
    .map((p) => `<tr><td>${ddmm(p.paidAt)}</td><td class="num">${brl(p.amount)}</td></tr>`)
    .join("");

  return `
    <div class="who">
      <div class="name">${esc(m.customerName)}</div>
      <div class="sub">${esc(m.vehicleLabel)} · ${esc(m.plate)}</div>
      <div class="sub">Atualizado em ${esc(m.generatedAtLabel)}</div>
    </div>
    ${hero}
    ${monthBlocks(s.days)}
    ${legend(s.days)}
    ${
      s.payments.length
        ? `<h3>Seus pagamentos</h3>
          <table class="pix">
            ${pixRows}
            <tr class="total"><td>Total</td><td class="num">${brl(s.totalPaid)}</td></tr>
          </table>`
        : ""
    }
  `;
}
