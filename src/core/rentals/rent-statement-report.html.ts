import type { RentStatement, StatementCycle, StatementDay } from "./rent-statement";

export interface RentStatementReportModel {
  customerName: string;
  vehicleLabel: string;
  plate: string;
  generatedAtLabel: string;
  statement: RentStatement;
  /** Rescinded: the day (always) and why (staff statement only). */
  termination: { dateLabel: string; reasons: string | null } | null;
  /** Débitos do cliente com a gente, com a origem ("Sinistro (15/09)"). */
  debts: { label: string; description: string | null; amount: number; balance: number }[];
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

/** dd/mm/aa de uma data de calendário (UTC). */
const ddmmyy = (d: Date) =>
  d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", timeZone: "UTC" });

/** Vigência: na diária o dia; no semanal/mensal o intervalo dd/mm/aa – dd/mm/aa. */
export const cycleRangeLabel = (c: StatementCycle) =>
  c.start.getTime() === c.end.getTime()
    ? ddmmyy(c.start)
    : `${ddmmyy(c.start)} – ${ddmmyy(c.end)}`;

/** Situação da vigência, em palavras de cliente. */
export function cycleStateLabel(c: StatementCycle): string {
  switch (c.state) {
    case "PAID":
      return c.paidLate ? "Pago com atraso" : "Pago";
    case "PARTIAL":
      return `Parcial · falta ${brl(c.missing)}`;
    case "OPEN":
      return "Vencido";
    case "WAIVED":
      return c.reason ? `Abonado · ${c.reason}` : "Abonado";
    case "UPCOMING":
      return "A vencer";
  }
}

/** Quando devia pagar: "Venceu 05/10/26" / "Vence 09/11/26". */
export function cycleDueLabel(c: StatementCycle): string {
  if (c.state === "WAIVED") return "Não cobra";
  return `${c.state === "UPCOMING" ? "Vence" : "Venceu"} ${ddmmyy(c.due)}`;
}

/** Uma linha da coluna Pagamento: o pagamento e, quando ele se dividiu, para onde/de onde. */
export interface CyclePaymentLine {
  text: string;
  note: string | null;
}

/**
 * Cada pagamento que entrou na vigência. O mesmo pix pode se dividir (R$ 100
 * numa diária de R$ 85): na vigência a que ele pertence ele aparece
 * INTEIRO, dizendo para onde foi a sobra; nas outras, só o pedaço, dizendo de
 * qual pagamento veio — senão o cliente vê R$ 85 e contesta o comprovante de
 * R$ 100.
 */
export function cyclePaymentLines(c: StatementCycle, s: RentStatement): CyclePaymentLine[] {
  // Onde cada pagamento caiu, em todas as vigências.
  const pieces = new Map<number, { cycle: StatementCycle; amount: number; own: boolean }[]>();
  for (const cy of s.cycles) {
    for (const p of cy.paidBy) {
      pieces.set(p.payment, [
        ...(pieces.get(p.payment) ?? []),
        { cycle: cy, amount: p.amount, own: p.own === true },
      ]);
    }
  }
  const what = (p: StatementCycle["paidBy"][number]) =>
    p.kind === "credit"
      ? `Desconto${p.label ? ` (${p.label})` : ""} ${ddmmyy(p.at)}`
      : ddmmyy(p.at);

  return c.paidBy.map((p) => {
    const all = pieces.get(p.payment) ?? [];
    // A vigência DONA do pagamento: a que ele pertence (dia a dia); sem ela
    // (saldo devedor, ou pagamento sem vigência própria), a que levou a maior parte.
    // No dia a dia, pagamento sem vigência própria (ela já estava paga) é todo
    // sobra: nenhuma linha o mostra como se fosse dela.
    const home =
      all.find((x) => x.own) ??
      (s.mode === "BY_DAY"
        ? null
        : all.reduce((best, x) => (x.amount > best.amount + 0.005 ? x : best), all[0]));
    if (Math.abs(p.amount - p.total) <= 0.005) {
      return { text: `${what(p)} · ${brl(p.total)}`, note: null };
    }
    if (!home || home.cycle !== c) {
      return {
        text: `${brl(p.amount)} · sobra de ${ddmmyy(p.at)}`,
        note: `do pagamento de ${brl(p.total)}`,
      };
    }
    const elsewhere = all.filter((x) => x.cycle !== c);
    const advance = Math.round((p.total - all.reduce((t, x) => t + x.amount, 0)) * 100) / 100;
    const parts = [
      ...elsewhere.map((x) => `${brl(x.amount)} foi para ${cycleRangeLabel(x.cycle)}`),
      ...(advance > 0.005 ? [`${brl(advance)} ficou de adiantamento`] : []),
    ];
    return {
      text: `${what(p)} · ${brl(p.total)}`,
      note: parts.length ? parts.join("; ") : null,
    };
  });
}

/**
 * Fechamento da tabela: o ESPERADO (vigências já vencidas — a vencer e abonado
 * não entram) contra o PAGO (todo pagamento do período). O que foi pago e não
 * coube em nenhuma vigência vencida é adiantamento, mostrado à parte para a
 * coluna de pagamento fechar com o total.
 */
/** Situação do total: o mesmo saldo do topo ("Falta pagar"), dito em uma palavra. */
export function totalsStateLabel(s: RentStatement): { label: string; state: "OPEN" | "PAID" } {
  if (s.balance > 0.005) return { label: `Deve ${brl(s.balance)}`, state: "OPEN" };
  if (s.credit > 0.005) return { label: `Crédito de ${brl(s.credit)}`, state: "PAID" };
  return { label: "Em dia", state: "PAID" };
}

export function statementTotals(s: RentStatement) {
  const due = s.cycles.filter((c) => c.state !== "UPCOMING" && c.state !== "WAIVED");
  const expected = Math.round(due.reduce((t, c) => t + c.amount, 0) * 100) / 100;
  const allocated = s.cycles.reduce((t, c) => t + c.paid, 0);
  const advance = Math.round((s.totalPaid - allocated) * 100) / 100;
  return { expected, paid: s.totalPaid, advance: advance > 0.005 ? advance : 0 };
}

const MONTHS = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];
const WEEKDAYS = ["D", "S", "T", "Q", "Q", "S", "S"];

/** Rótulo curto no dia em que o ciclo fecha. */
export const CLOSES: Partial<Record<string, string>> = {
  WEEKLY: "fecha semana",
  MONTHLY: "fecha mês",
  YEARLY: "fecha ano",
};
/** Legenda do fechamento, pelas periodicidades que aparecem no extrato. */
export function closingLegend(days: StatementDay[]): string | null {
  const periods = new Set(days.map((d) => d.closesCycle).filter(Boolean));
  const names = [
    periods.has("WEEKLY") ? "a semana" : null,
    periods.has("MONTHLY") ? "o mês" : null,
    periods.has("YEARLY") ? "o ano" : null,
  ].filter(Boolean);
  if (!names.length) return null;
  return `Dia em que fecha ${names.join(" / ")}`;
}

const MARK: Record<StatementDay["state"], string> = {
  PAID: "✓",
  PARTIAL: "◐",
  OPEN: "✗",
  WAIVED: "–",
  OFF: "",
  UPCOMING: "·",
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
  .cal .r {
    font-size: 6.5pt; display: block; line-height: 1.1; padding: 1pt 2pt 0;
    overflow: hidden; max-height: 15pt; word-break: break-word;
  }
  .d-PAID { background: #DCFCE7; color: #166534; }
  .d-PARTIAL, .d-OPEN { background: #FEE4E2; color: #B42318; }
  .d-WAIVED { background: #F4F4F5; color: #52525B; }
  .d-OFF { color: #A1A1AA; }
  .d-UPCOMING { border: 0.75pt dashed #D4D4D8; color: #52525B; }
  /* Último dia da semana/mês: contorno escuro + "fecha", para o ciclo ter borda. */
  .cal td.close { box-shadow: inset 0 0 0 1.5pt #18181B; }
  .cal .c { font-size: 6.5pt; display: block; line-height: 1; font-weight: bold; }
  .legend span.sw.close { box-shadow: inset 0 0 0 1.5pt #18181B; }

  .legend { display: flex; flex-wrap: wrap; gap: 6pt 14pt; margin: 0 0 18pt; font-size: 11pt; }
  .legend span.sw { display: inline-block; width: 16pt; text-align: center; border-radius: 3pt; margin-right: 4pt; }

  h3 { font-size: 12pt; margin: 0 0 6pt; letter-spacing: 0.6pt; text-transform: uppercase; }

  table.cycles { width: 100%; border-collapse: collapse; font-size: 11pt; margin-bottom: 18pt; }
  table.cycles td { padding: 5pt 4pt; border-bottom: 0.5pt solid #E4E4E7; vertical-align: top; }
  table.cycles td.num { text-align: right; white-space: nowrap; }
  table.cycles .v { font-weight: bold; }
  table.cycles .x { color: #52525B; font-size: 9.5pt; }
  .cycles-page { break-inside: avoid; }
  .cycles-page.next { break-before: page; }
  table.cycles tr { break-inside: avoid; }
  table.cycles tr.head td { font-size: 9pt; color: #52525B; font-weight: bold; text-transform: uppercase; letter-spacing: 0.4pt; }
  table.cycles tr.total td { font-weight: bold; border-bottom: none; border-top: 1.5pt solid #18181B; }
  table.cycles .st { display: inline-block; font-size: 9pt; font-weight: bold; border-radius: 3pt; padding: 1pt 5pt; margin-top: 2pt; }
  .st-PAID { background: #DCFCE7; color: #166534; }
  .st-PARTIAL { background: #FEF3C7; color: #92400E; }
  .st-OPEN { background: #FEE4E2; color: #B42318; }
  .st-WAIVED, .st-UPCOMING { background: #F4F4F5; color: #52525B; }

  .debts { margin: 0 0 18pt; }
  .debt { border: 0.75pt solid #E4E4E7; border-radius: 6pt; padding: 8pt 10pt; margin-bottom: 6pt; }
  .debt .t { font-weight: bold; }
  .debt .d { color: #52525B; font-size: 10pt; }
  .debt .b { font-size: 11pt; margin-top: 3pt; }
  .debt .b.ok { color: #166534; font-weight: bold; }
  .bar { height: 6pt; background: #F4F4F5; border-radius: 3pt; margin-top: 5pt; overflow: hidden; }
  .bar span { display: block; height: 100%; background: #166534; }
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
        // Abono com motivo liberado: o motivo vai no próprio dia (não na
        // legenda), para o cliente ler "Domingo"/"Manutenção" onde aconteceu.
        const mark =
          d?.state === "WAIVED" && d.reason
            ? `<span class="r">${esc(d.reason)}</span>`
            : `<span class="m">${d ? MARK[d.state] : ""}</span>`;
        cells.push(
          d
            ? `<td class="d-${d.state}${d.closesCycle ? " close" : ""}"><span class="n">${n}</span>${mark}${
                d.closesCycle ? `<span class="c">${CLOSES[d.closesCycle] ?? "fecha"}</span>` : ""
              }</td>`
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
  const items = [
    has("PAID") ? ["PAID", "Pago"] : null,
    has("WAIVED") ? ["WAIVED", "Abonado"] : null,
    has("PARTIAL") ? ["PARTIAL", "Pago em parte"] : null,
    has("OPEN") ? ["OPEN", "Falta pagar"] : null,
    has("UPCOMING") ? ["UPCOMING", "Ainda não venceu"] : null,
  ].filter((i): i is string[] => i !== null);
  const closing = closingLegend(days);

  return `<div class="legend">${items
    .map(
      ([state, label]) =>
        `<div><span class="sw d-${state}">${MARK[state as StatementDay["state"]]}</span>${label}</div>`,
    )
    .join("")}${closing ? `<div><span class="sw close">&nbsp;</span>${closing}</div>` : ""}</div>`;
}

export function renderRentStatementHtml(m: RentStatementReportModel): string {
  const s = m.statement;
  const owes = s.balance > 0;

  const hero = owes
    ? `<div class="hero owe">
        <div class="k">FALTA PAGAR</div>
        <div class="v">${brl(s.balance)}</div>
        ${
          !s.openFrom
            ? ""
            : s.mode === "BY_DAY"
              ? `<div class="s">${s.openDays} ${s.openDays === 1 ? "dia" : "dias"} sem pagamento completo</div>`
              : `<div class="s">Em aberto desde ${ddmm(s.openFrom)}</div>`
        }
      </div>`
    : `<div class="hero ok">
        <div class="k">TUDO EM DIA ✓</div>
        ${s.paidThrough ? `<div class="s">Pago até ${ddmm(s.paidThrough)}</div>` : ""}
        ${s.credit > 0 ? `<div class="s">Crédito de ${brl(s.credit)}</div>` : ""}
      </div>`;

  // Débito: a origem e quanto falta — uma linha por débito, sem conta.
  const debtBlock = m.debts.length
    ? `<div class="debts"><h3>Seus débitos</h3>${m.debts
        .map((d) => {
          const paid = Math.max(0, d.amount - d.balance);
          const pct = d.amount > 0 ? Math.min(100, (paid / d.amount) * 100) : 100;
          return `<div class="debt">
            <div class="t">${esc(d.label)}</div>
            ${d.description ? `<div class="d">${esc(d.description)}</div>` : ""}
            ${
              d.balance > 0
                ? `<div class="b">Falta ${brl(d.balance)} de ${brl(d.amount)}</div>`
                : `<div class="b ok">Quitado ✓</div>`
            }
            <div class="bar"><span style="width:${pct.toFixed(1)}%"></span></div>
          </div>`;
        })
        .join("")}</div>`
    : "";

  const totals = statementTotals(s);
  const totalsState = totalsStateLabel(s);
  const cycleRows = s.cycles.map(
    (c) => `<tr>
        <td><div class="v">${esc(cycleRangeLabel(c))}</div><div class="x">${esc(cycleDueLabel(c))}</div></td>
        <td class="num">${c.state === "WAIVED" ? "–" : brl(c.amount)}</td>
        <td>${
          cyclePaymentLines(c, s)
            .map((l) => `<div>${esc(l.text)}${l.note ? `<div class="x">${esc(l.note)}</div>` : ""}</div>`)
            .join("") || "–"
        }</td>
        <td><span class="st st-${c.state}">${esc(cycleStateLabel(c))}</span></td>
      </tr>`,
  );
  if (totals.advance) {
    cycleRows.push(
      `<tr><td><div class="v">Adiantamento</div></td><td class="num">–</td><td>${brl(totals.advance)}</td><td></td></tr>`,
    );
  }
  // Até 15 linhas por página, cada pedaço com o próprio cabeçalho; o total
  // fecha o último. Uma diária de meses viraria uma tabela sem fim.
  const ROWS_PER_PAGE = 15;
  const chunks: string[][] = [];
  for (let i = 0; i < cycleRows.length; i += ROWS_PER_PAGE) {
    chunks.push(cycleRows.slice(i, i + ROWS_PER_PAGE));
  }
  const cycleTable = chunks
    .map(
      (rows, i) => `<div class="cycles-page${i > 0 ? " next" : ""}">
        <h3>Vigências e pagamentos${chunks.length > 1 ? ` (${i + 1}/${chunks.length})` : ""}</h3>
        <table class="cycles">
          <tr class="head"><td>Vigência</td><td class="num">Valor</td><td>Pagamento</td><td>Situação</td></tr>
          ${rows.join("")}
          ${
            i === chunks.length - 1
              ? `<tr class="total"><td>Total</td><td class="num">${brl(totals.expected)}</td><td>${brl(totals.paid)}</td><td><span class="st st-${totalsState.state}">${esc(totalsState.label)}</span></td></tr>`
              : ""
          }
        </table>
      </div>`,
    )
    .join("");

  return `
    <div class="who">
      <div class="name">${esc(m.customerName)}</div>
      <div class="sub">${esc(m.vehicleLabel)} · ${esc(m.plate)}</div>
      <div class="sub">Atualizado em ${esc(m.generatedAtLabel)}</div>${
        m.termination
          ? `
      <div class="sub"><strong>Rescindida em ${esc(m.termination.dateLabel)}</strong>${
            m.termination.reasons ? ` · ${esc(m.termination.reasons)}` : ""
          }</div>`
          : ""
      }
      <div class="sub">${
        s.mode === "BY_DAY"
          ? "Cada pagamento aparece no dia (ou na semana/mês) a que ele se refere, com a data em que você pagou"
          : "Seus pagamentos abatem o aluguel mais antigo primeiro"
      }</div>
    </div>
    ${hero}
    ${
      s.current
        ? `<div class="sub" style="margin:-10pt 0 16pt">Próximo vencimento: ${ddmm(s.current.due)} · ${brl(s.current.amount)}</div>`
        : ""
    }
    ${debtBlock}
    ${monthBlocks(s.days)}
    ${legend(s.days)}
    ${cycleTable}
  `;
}
