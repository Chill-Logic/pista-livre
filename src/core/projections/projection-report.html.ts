import type { ProjectionReportModel } from "./projection-report.model";

const BRL = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

function brl(v: number): string {
  return BRL.format(v);
}
function pct(v: number, digits = 0): string {
  return `${(v * 100).toFixed(digits).replace(".", ",")}%`;
}
function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) =>
    c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : "&quot;",
  );
}

/**
 * Folha de estilo do relatório. Sóbria de propósito: quem lê é o contador, e o
 * vermelho da marca aponta (regra 60/30/10) em vez de decorar — números em
 * cinza-grafite, uma linha vermelha por seção, zebra leve nas tabelas.
 */
export const PROJECTION_REPORT_CSS = `
  body { font-size: 9.5pt; line-height: 1.45; color: #18181B; }
  h1, h2, h3 { color: #1C1C1F; }
  h1 { font-size: 16pt; text-align: left; margin: 0 0 2pt; letter-spacing: -0.2pt; }
  h2 {
    font-size: 10.5pt; text-transform: uppercase; letter-spacing: 0.6pt;
    margin: 20pt 0 7pt; padding-bottom: 3pt;
    border-bottom: 1.5pt solid #E4141B;
  }
  h3 { font-size: 9.5pt; margin: 10pt 0 4pt; color: #3F3F46; }
  p { margin: 0 0 6pt; text-align: left; }
  .pl-logo { text-align: left; margin: 0 0 10pt; }
  .pl-logo img { height: 34px; }
  .muted { color: #52525B; }
  .tiny { font-size: 8pt; }

  .doc-head {
    border-top: 2pt solid #1C1C1F; padding-top: 8pt; margin-bottom: 4pt;
    display: flex; justify-content: space-between; gap: 16pt;
  }
  .doc-head .who { font-size: 8.5pt; color: #52525B; text-align: right; }

  .kpis { display: flex; gap: 8pt; margin: 10pt 0 4pt; }
  .kpi {
    flex: 1; border: 0.75pt solid #E4E4E7; border-radius: 4pt;
    padding: 7pt 9pt; background: #FAFAF9;
  }
  .kpi .k { font-size: 7.5pt; text-transform: uppercase; letter-spacing: 0.5pt; color: #52525B; }
  .kpi .v { font-size: 13pt; font-weight: bold; margin-top: 2pt; }
  .kpi .s { font-size: 7.5pt; color: #52525B; }
  .kpi.accent .v { color: #E4141B; }

  table { width: 100%; border-collapse: collapse; font-size: 9pt; margin: 4pt 0 2pt; }
  th, td { padding: 4pt 6pt; border-bottom: 0.5pt solid #E4E4E7; text-align: left; }
  th {
    font-size: 7.5pt; text-transform: uppercase; letter-spacing: 0.4pt;
    color: #52525B; border-bottom: 0.75pt solid #D4D4D8;
  }
  tbody tr:nth-child(even) { background: #FAFAF9; }
  tfoot td { font-weight: bold; border-top: 0.75pt solid #D4D4D8; border-bottom: none; }
  .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .neg { color: #B42318; }

  ul.premissas { margin: 0 0 4pt 0; padding: 0; list-style: none; }
  ul.premissas li {
    margin: 0 0 4pt; padding-left: 12pt; position: relative;
  }
  ul.premissas li::before {
    content: ""; position: absolute; left: 0; top: 4.5pt;
    width: 4pt; height: 4pt; background: #E4141B; border-radius: 50%;
  }

  .bar-row { display: flex; align-items: center; gap: 6pt; margin-bottom: 2.5pt; }
  .bar-row .lbl { width: 48pt; font-size: 8pt; color: #52525B; }
  /* display:block nos dois: span inline ignora width/height, e a barra some. */
  .bar-row .track {
    flex: 1; display: block; background: #F4F4F5; height: 8pt; border-radius: 2pt;
  }
  .bar-row .fill {
    display: block; background: #1C1C1F; height: 8pt; border-radius: 2pt; min-width: 1pt;
  }
  .bar-row .val { width: 62pt; text-align: right; font-size: 8pt; font-variant-numeric: tabular-nums; }

  .cols { display: flex; gap: 14pt; break-inside: avoid; }
  .cols > * { flex: 1; }

  .note {
    margin-top: 16pt; padding: 7pt 9pt; background: #F4F4F5;
    border-left: 2pt solid #A1A1AA; font-size: 8pt; color: #3F3F46;
  }
  section { break-inside: auto; }
  h2 { break-after: avoid; }
  tr { break-inside: avoid; }
`;

function kpi(
  label: string,
  value: string,
  sub: string,
  accent = false,
): string {
  return `<div class="kpi${accent ? " accent" : ""}">
    <div class="k">${esc(label)}</div>
    <div class="v">${esc(value)}</div>
    <div class="s">${esc(sub)}</div>
  </div>`;
}

/** Relatório técnico da projeção, em HTML (o adapter faz o PDF). */
export function renderProjectionReportHtml(m: ProjectionReportModel): string {
  const { company, totals, months } = m;
  const d = m.delinquency;
  const perMonth = (v: number) => v / months;

  const companyLine = [
    company?.legalName,
    company?.document ? `CNPJ ${company.document}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  // --- despesas
  const expenseRows = m.expenses
    .map(
      (e) => `<tr>
        <td>${esc(e.label)}</td>
        <td class="num">${brl(perMonth(e.total))}</td>
        <td class="num">${brl(e.total)}</td>
        <td class="num">${pct(totals.costs > 0 ? e.total / totals.costs : 0)}</td>
      </tr>`,
    )
    .join("");

  // --- cenários
  const scenarioRows = m.scenarios
    .map(
      (s) => `<tr>
        <td>${esc(s.label)}<div class="tiny muted">${esc(s.detail)}</div></td>
        <td class="num">${brl(s.revenue)}</td>
        <td class="num">${brl(s.costs)}</td>
        <td class="num${s.profit < 0 ? " neg" : ""}">${brl(s.profit)}</td>
        <td class="num${s.profit < 0 ? " neg" : ""}">${pct(s.margin)}</td>
      </tr>`,
    )
    .join("");

  // --- tendência mensal (barras proporcionais ao maior mês)
  const maxCost = Math.max(1, ...m.monthly.map((p) => p.maintenanceCost));
  const trendBars = m.monthly
    .map(
      (p) => `<div class="bar-row">
        <span class="lbl">${esc(p.label)}</span>
        <span class="track"><span class="fill" style="width:${Math.round((p.maintenanceCost / maxCost) * 100)}%"></span></span>
        <span class="val">${brl(p.maintenanceCost)}</span>
      </div>`,
    )
    .join("");

  const monthlyRows = m.monthly
    .map(
      (p) => `<tr>
        <td>${esc(p.label)}</td>
        <td class="num">${p.maintenances}</td>
        <td class="num">${p.inspections}</td>
        <td class="num">${brl(p.maintenanceCost)}</td>
      </tr>`,
    )
    .join("");

  const list = (items: { label: string; cost: number; count: number }[]) =>
    items.length === 0
      ? `<p class="tiny muted">Sem registros.</p>`
      : `<table><thead><tr><th>Item</th><th class="num">Qtd.</th><th class="num">Custo</th></tr></thead><tbody>${items
          .map(
            (i) =>
              `<tr><td>${esc(i.label)}</td><td class="num">${i.count}</td><td class="num">${brl(i.cost)}</td></tr>`,
          )
          .join("")}</tbody></table>`;

  const vehicleRows = m.vehicles
    .map(
      (v) => `<tr>
        <td>${esc(v.label)}${v.plate ? `<div class="tiny muted">${esc(v.plate)}</div>` : ""}</td>
        <td>${v.active ? "Sim" : "Não"}</td>
        <td class="num">${brl(perMonth(v.revenue))}</td>
        <td class="num">${brl(perMonth(v.maintenance))}</td>
        <td class="num">${brl(perMonth(v.suppliersCost))}</td>
        <td class="num">${brl(perMonth(v.financing))}</td>
        <td class="num${v.result < 0 ? " neg" : ""}">${brl(perMonth(v.result))}</td>
        <td class="num${v.result < 0 ? " neg" : ""}">${v.revenue > 0 ? pct(v.result / v.revenue) : "—"}</td>
      </tr>`,
    )
    .join("");

  const financingRows = m.financings
    .map(
      (f) => `<tr>
        <td>${esc(f.label)}${f.plate ? `<div class="tiny muted">${esc(f.plate)}</div>` : ""}</td>
        <td class="num">${brl(f.monthly)}</td>
        <td class="num">${f.remaining}</td>
        <td class="num">${brl(f.monthly * f.remaining)}</td>
      </tr>`,
    )
    .join("");

  return `
<div class="doc-head">
  <div>
    <h1>Relatório técnico — Projeção operacional</h1>
    <p class="muted tiny">${esc(companyLine || "Pista Livre")}</p>
  </div>
  <div class="who">
    Emitido em ${esc(m.generatedAtLabel)}<br>
    ${esc(m.generatedBy)}<br>
    Horizonte: ${months} ${months === 1 ? "mês" : "meses"}
  </div>
</div>

<section>
  <h2>Resumo executivo</h2>
  <div class="kpis">
    ${kpi("Faturamento projetado", brl(totals.revenue), `${brl(perMonth(totals.revenue))}/mês`, true)}
    ${kpi("Despesas", brl(totals.costs), `${brl(perMonth(totals.costs))}/mês`)}
    ${kpi("Resultado", brl(totals.profit), `${brl(perMonth(totals.profit))}/mês`)}
    ${kpi("Margem", pct(totals.margin, 1), "sobre o faturamento")}
  </div>
  <p class="tiny muted">
    Frota considerada: ${m.fleet.total} veículo(s), ${m.fleet.active} em locação na simulação
    (ocupação de ${pct(m.fleet.total > 0 ? m.fleet.active / m.fleet.total : 0)}).
    Ponto de equilíbrio: ${m.breakEven == null ? "não aplicável" : `${m.breakEven} veículo(s) alugado(s) ao preço médio de ${brl(m.avgWeeklyRent)}/semana`}.
  </p>
</section>

<section>
  <h2>Premissas do cálculo</h2>
  <ul class="premissas">
    <li><strong>Melhor caso de ocupação.</strong> O faturamento assume que os ${m.fleet.active} veículo(s) marcados como alugados permanecem alugados durante os ${months} ${months === 1 ? "mês" : "meses"}, sem vacância entre locatários.</li>
    <li><strong>Manutenção pessimista.</strong> Aplica-se ${brl(m.maintenanceBase.monthlyPerVehicle)}/mês a <em>cada</em> veículo alugado${m.maintenanceBase.worst ? `, valor derivado do pior veículo da frota (${esc(m.maintenanceBase.worst.label)} ${esc(m.maintenanceBase.worst.plate)}: ${brl(m.maintenanceBase.worst.totalCost)} em ${m.maintenanceBase.worst.months} ${m.maintenanceBase.worst.months === 1 ? "mês" : "meses"})` : ""}. É o teto, não a média${m.hasMaintenanceHistory ? `: a manutenção realizada da frota foi ${brl(m.realMaintenanceMonthlyAvg)}/mês nos últimos ${m.monthly.length} meses` : " (ainda não há manutenção lançada no sistema para comparar)"}.</li>
    <li><strong>Veículo parado não gera manutenção</strong>, mas continua custando os custos fixos e o financiamento — por isso a frota ociosa aparece como prejuízo, não como custo zero.</li>
    <li><strong>Receita é contratada, não realizada.</strong> O faturamento é o valor devido pelos contratos; não desconta inadimplência. O efeito dela está na seção própria${d.rate > 0 ? " e no cenário ajustado" : ""}.</li>
    <li><strong>Mês comercial de 4 semanas</strong> para converter o aluguel semanal em mensal; custos fixos são mensais.</li>
  </ul>
</section>

<section>
  <h2>Composição das despesas</h2>
  <table>
    <thead><tr><th>Natureza</th><th class="num">Por mês</th><th class="num">No período</th><th class="num">% do total</th></tr></thead>
    <tbody>${expenseRows}</tbody>
    <tfoot><tr>
      <td>Total</td>
      <td class="num">${brl(perMonth(totals.costs))}</td>
      <td class="num">${brl(totals.costs)}</td>
      <td class="num">100%</td>
    </tr></tfoot>
  </table>
</section>

<section>
  <h2>Sensibilidade</h2>
  <p class="tiny muted">O cenário-base é o melhor caso. Abaixo, o que acontece ao resultado quando a ocupação cai ou a inadimplência observada se confirma. Custos fixos (por veículo, financiamento e da empresa) não variam com a ocupação — é isso que achata a margem rápido.</p>
  <table>
    <thead><tr><th>Cenário</th><th class="num">Faturamento</th><th class="num">Despesas</th><th class="num">Resultado</th><th class="num">Margem</th></tr></thead>
    <tbody>${scenarioRows}</tbody>
  </table>
</section>

<section>
  <h2>Inadimplência observada</h2>
  ${
    d.hasData
      ? `<div class="kpis">
          ${kpi("Vencido em aberto", brl(d.overdueAmount), `${d.overdueCount} cobrança(s)`)}
          ${kpi("A vencer", brl(d.pendingAmount), `${d.pendingCount} cobrança(s)`)}
          ${kpi("Pagas em atraso", String(d.lateCount), `de ${d.paidCount} · média ${d.avgDaysLate} dia(s)`)}
          ${kpi("Taxa", pct(d.rate, 1), "vencido ÷ (vencido + a vencer)")}
        </div>
        <p class="tiny muted">Base local de cobranças emitidas pelo sistema (gateway e recebimentos fora dele). Clientes marcados como teste ficam de fora.</p>`
      : `<p class="tiny muted">Ainda não há cobranças emitidas pelo sistema para medir inadimplência — por isso não há cenário ajustado por ela acima. A partir das primeiras cobranças, esta seção passa a trazer o vencido em aberto, o atraso médio e a taxa.</p>`
  }
</section>

${
  m.hasMaintenanceHistory
    ? `<section>
  <h2>Custos reais de manutenção — histórico</h2>
  <p class="tiny muted">Dado realizado (manutenções lançadas no sistema), não projeção. Serve para aferir se a premissa pessimista acima está calibrada.</p>
  <h3>Gasto por mês</h3>
  ${trendBars}
  <table>
    <thead><tr><th>Mês</th><th class="num">Manutenções</th><th class="num">Vistorias</th><th class="num">Gasto</th></tr></thead>
    <tbody>${monthlyRows}</tbody>
    <tfoot><tr>
      <td>Total</td>
      <td class="num">${m.maintenanceSummary.count}</td>
      <td class="num">${m.inspectionCount}</td>
      <td class="num">${brl(m.maintenanceSummary.totalCost)}</td>
    </tr></tfoot>
  </table>
  <p class="tiny muted">Custo médio por manutenção: ${brl(m.maintenanceSummary.avgCost)} · últimos 90 dias: ${brl(m.maintenanceSummary.cost90d)} em ${m.maintenanceSummary.count90d} intervenção(ões)${m.maintenanceSummary.withoutCost > 0 ? ` · ${m.maintenanceSummary.withoutCost} manutenção(ões) sem valor lançado (subestimam o total)` : ""}.</p>

  <div class="cols">
    <div>
      <h3>Por serviço</h3>
      ${list(m.byService)}
    </div>
    <div>
      <h3>Por oficina</h3>
      ${list(m.byProvider)}
    </div>
  </div>
</section>`
    : ""
}

<section>
  <h2>Projeção por veículo</h2>
  <p class="tiny muted">Valores mensais. "Resultado" = aluguel − (manutenção + custos fixos + financiamento) do próprio veículo; o custo fixo da empresa não é rateado aqui.</p>
  <table>
    <thead><tr>
      <th>Veículo</th><th>Alugado</th><th class="num">Aluguel</th><th class="num">Manut.</th>
      <th class="num">Fornec.</th><th class="num">Financ.</th><th class="num">Resultado</th><th class="num">Margem</th>
    </tr></thead>
    <tbody>${vehicleRows}</tbody>
  </table>
  ${
    m.extraCount > 0
      ? `<p class="tiny muted">Inclui ${m.extraCount} veículo(s) hipotético(s) de planejamento de aquisição.</p>`
      : ""
  }
  ${
    m.idleVehicles > 0
      ? `<p class="tiny muted">${m.idleVehicles} veículo(s) da frota ficaram fora da tabela por não terem tarifa nem custo cadastrado — não entram no faturamento nem na despesa.</p>`
      : ""
  }
</section>

${
  m.financings.length > 0
    ? `<section>
        <h2>Financiamentos — alívio futuro do custo fixo</h2>
        <p class="tiny muted">Parcelas em aberto por veículo. À medida que cada financiamento encerra, a parcela deixa de pesar no custo mensal — ${brl(m.financingMonthlyTotal)}/mês hoje saem gradualmente da operação.</p>
        <table>
          <thead><tr><th>Veículo</th><th class="num">Parcela</th><th class="num">Restantes</th><th class="num">Saldo</th></tr></thead>
          <tbody>${financingRows}</tbody>
          <tfoot><tr>
            <td>Total</td>
            <td class="num">${brl(m.financingMonthlyTotal)}</td>
            <td class="num">—</td>
            <td class="num">${brl(m.financingOutstanding)}</td>
          </tr></tfoot>
        </table>
      </section>`
    : ""
}

<div class="note">
  <strong>Nota metodológica.</strong> Este relatório é gerado pelo sistema a partir dos dados cadastrais da operação
  (tarifas, custos fixos, financiamentos e manutenções lançadas) e da simulação parametrizada pela gestão em
  ${esc(m.generatedAtLabel)}. O faturamento é <em>contratado</em>, não realizado; a manutenção usa premissa de pior caso.
  Não constitui demonstração contábil nem peça de auditoria — é um instrumento de planejamento, destinado à avaliação
  técnica de custos, margem e viabilidade.
</div>
`;
}
