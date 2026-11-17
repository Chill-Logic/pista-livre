import { WEEKS_PER_MONTH } from "../rentals/rental.entity";
import { stampInBrasilia } from "../shared/date";
import type { HtmlPdfRenderer } from "../ports/html-pdf.port";
import type { AnalyticsService, DashboardData } from "../analytics/analytics.service";
import type { PaymentRepository } from "../payments/payment.repository";
import type { CompanyRepository } from "../companies/company.repository";
import {
  decodeProjectionState,
  projectOperation,
  PROJECTION_DEFAULTS,
  type ProjectionTotals,
  type ProjectionVehicle,
} from "./projection";
import type {
  ProjectionDelinquency,
  ProjectionReportModel,
  ProjectionScenario,
} from "./projection-report.model";
import {
  PROJECTION_REPORT_CSS,
  renderProjectionReportHtml,
} from "./projection-report.html";

/** Ocupações alternativas da análise de sensibilidade. */
const SENSITIVITY = [0.9, 0.8];

const TOP_N = 6;

/**
 * O relatório técnico que vai para o contador/investidor. Pega a MESMA conta da
 * tela de Projeções (`projectOperation`, compartilhada) e a cerca do que o
 * leitor de fora precisa para julgá-la: as premissas ditas em voz alta, o custo
 * realizado de manutenção (que afere a premissa pessimista), a inadimplência
 * observada e cenários de ocupação menor.
 *
 * A projeção sozinha é o melhor caso; um relatório que só mostra o melhor caso
 * não serve para decidir investimento.
 */
export class ProjectionReportService {
  constructor(
    private readonly analytics: AnalyticsService,
    private readonly payments: PaymentRepository,
    private readonly companies: CompanyRepository,
    private readonly htmlPdf: HtmlPdfRenderer,
  ) {}

  /** Monta o modelo do relatório (sem Chromium — dá para conferir sozinho). */
  async buildModel(input: {
    sim?: string;
    generatedBy: string;
  }): Promise<ProjectionReportModel> {
    const [dashboard, stats, company] = await Promise.all([
      this.analytics.getDashboard(),
      this.payments.delinquencyStats(),
      this.companies.getCurrent(),
    ]);

    const { vehicles, defaults } = projectionSeed(dashboard);
    const state = decodeProjectionState(input.sim, vehicles, defaults);
    const totals = projectOperation(state, vehicles);

    const lines = [...totals.real, ...totals.extra];
    const activeUnits = lines
      .filter((l) => l.active)
      .reduce((s, l) => s + l.qty, 0);
    const totalUnits = lines.reduce((s, l) => s + l.qty, 0);

    const delinquency = toDelinquency(stats);
    const financings = financingRows(dashboard);

    return {
      generatedAtLabel: brasiliaLabel(new Date()),
      generatedBy: input.generatedBy,
      months: totals.months,
      company: company
        ? { legalName: company.legalName, document: company.document }
        : null,

      totals,
      fleet: { total: totalUnits, active: activeUnits },
      avgWeeklyRent: avgRent(lines, state.rent),
      breakEven: breakEven(totals, lines, activeUnits),

      maintenanceBase: {
        monthlyPerVehicle: state.maint,
        worst: dashboard.conservative.worstVehicle,
      },
      realMaintenanceMonthlyAvg: realMaintenanceAvg(dashboard),
      hasMaintenanceHistory: dashboard.maintenance.count > 0,

      expenses: [
        { label: "Manutenção (premissa de pior caso)", total: totals.maintenance },
        { label: "Custos fixos por veículo", total: totals.suppliers },
        { label: "Financiamento da frota", total: totals.financing },
        { label: "Custo fixo da empresa", total: totals.company },
      ].filter((e) => e.total > 0),

      scenarios: scenarios(totals, delinquency),
      delinquency,

      monthly: dashboard.monthly.map((p) => ({
        label: p.label,
        maintenances: p.maintenances,
        inspections: p.inspections,
        maintenanceCost: p.maintenanceCost,
      })),
      maintenanceSummary: {
        totalCost: dashboard.maintenance.totalCost,
        cost90d: dashboard.maintenance.cost90d,
        count: dashboard.maintenance.count,
        count90d: dashboard.maintenance.count90d,
        avgCost: dashboard.maintenance.avgCost,
        withoutCost: dashboard.maintenance.withoutCost,
      },
      inspectionCount: dashboard.inspections.count,
      byService: topCosts(dashboard.maintenance.byService),
      byProvider: topCosts(dashboard.maintenance.byProvider),

      // Veículo sem tarifa e sem custo não entra: linha de zeros só afasta o
      // leitor do que importa (a tabela do contador não é um inventário).
      vehicles: lines.filter((l) => l.revenue > 0 || l.cost > 0),
      idleVehicles: lines.filter((l) => l.revenue === 0 && l.cost === 0).length,
      extraCount: totals.extra.reduce((s, l) => s + l.qty, 0),
      financings,
      financingMonthlyTotal: financings.reduce((s, f) => s + f.monthly, 0),
      financingOutstanding: financings.reduce(
        (s, f) => s + f.monthly * f.remaining,
        0,
      ),
    };
  }

  /** O PDF pronto para enviar ao contador. */
  async generatePdf(input: {
    sim?: string;
    generatedBy: string;
  }): Promise<{ fileName: string; pdf: Buffer }> {
    const model = await this.buildModel(input);
    const pdf = await this.htmlPdf.fromHtml(renderProjectionReportHtml(model), {
      title: "Relatório técnico — Projeção operacional",
      css: PROJECTION_REPORT_CSS,
      pageNumbers: true,
    });
    return {
      fileName: `relatorio-projecao-${stampInBrasilia()}.pdf`,
      pdf,
    };
  }
}

// --- helpers (puros) ---------------------------------------------------------

/**
 * A frota real e os padrões com que a projeção começa. Um lugar só para o PDF,
 * a tela e a API semearem igual — se divergirem, o PDF não bate com o que o
 * sócio viu.
 */
export function projectionSeed(dashboard: DashboardData): {
  vehicles: ProjectionVehicle[];
  defaults: { rent: number; maint: number; company: number; months: number };
} {
  const vehicles: ProjectionVehicle[] = dashboard.vehicleRanking.map((v) => ({
    id: v.vehicleId,
    label: v.label,
    plate: v.plate,
    rented: v.status === "RENTED",
    weeklyRent: v.weeklyRent,
    supplierMonthly: v.supplierMonthly,
    financings: v.financings,
  }));

  const defaults = {
    rent: PROJECTION_DEFAULTS.weeklyRent,
    maint: Math.round(dashboard.conservative.monthlyPerVehicle),
    // Mesmo overhead que a tela semeia: fornecedores + parcelas de dívida da
    // empresa.
    company: Math.round(
      dashboard.companyMonthlySuppliers + dashboard.companyMonthlyDebts,
    ),
    months: PROJECTION_DEFAULTS.months,
  };
  return { vehicles, defaults };
}

function brasiliaLabel(d: Date): string {
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Sao_Paulo",
  });
}

function toDelinquency(stats: {
  overdue: { count: number; amount: number };
  pending: { count: number; amount: number };
  paid: { count: number; lateCount: number; avgDaysLate: number };
}): ProjectionDelinquency {
  const base = stats.overdue.amount + stats.pending.amount;
  return {
    hasData: stats.overdue.count + stats.pending.count + stats.paid.count > 0,
    overdueAmount: stats.overdue.amount,
    overdueCount: stats.overdue.count,
    pendingAmount: stats.pending.amount,
    pendingCount: stats.pending.count,
    paidCount: stats.paid.count,
    lateCount: stats.paid.lateCount,
    avgDaysLate: stats.paid.avgDaysLate,
    rate: base > 0 ? stats.overdue.amount / base : 0,
  };
}

/** Preço médio semanal entre as unidades alugadas (fallback: o padrão da tela). */
function avgRent(
  lines: { active: boolean; qty: number; rent: number }[],
  fallback: number,
): number {
  const active = lines.filter((l) => l.active);
  const units = active.reduce((s, l) => s + l.qty, 0);
  if (units === 0) return fallback;
  return active.reduce((s, l) => s + l.rent * l.qty, 0) / units;
}

/**
 * Quantos veículos alugados pagam o custo que NÃO depende de ocupação
 * (fornecedores + financiamento da frota inteira + overhead). Cada veículo alugado
 * contribui com o aluguel menos a própria manutenção.
 */
function breakEven(
  totals: ProjectionTotals,
  lines: { active: boolean; qty: number; rent: number; maint: number }[],
  activeUnits: number,
): number | null {
  const months = totals.months;
  const fixedMonthly = (totals.suppliers + totals.financing + totals.company) / months;
  if (fixedMonthly <= 0) return 0;
  if (activeUnits === 0) return null;

  const active = lines.filter((l) => l.active);
  const contribution =
    active.reduce(
      (s, l) => s + (l.rent * WEEKS_PER_MONTH - l.maint) * l.qty,
      0,
    ) / activeUnits;
  if (contribution <= 0) return null;
  return Math.ceil(fixedMonthly / contribution);
}

/** Média mensal realizada de manutenção, pela série do dashboard. */
function realMaintenanceAvg(d: DashboardData): number {
  if (d.monthly.length === 0) return 0;
  const sum = d.monthly.reduce((s, p) => s + p.maintenanceCost, 0);
  return sum / d.monthly.length;
}

/**
 * Cenários. O modelo é linear: faturamento e manutenção acompanham a ocupação,
 * fornecedores/financiamento/overhead não — é exatamente isso que o contador
 * precisa enxergar, porque é o que derruba a margem quando o veículo para.
 */
function scenarios(
  totals: ProjectionTotals,
  d: ProjectionDelinquency,
): ProjectionScenario[] {
  const fixed = totals.suppliers + totals.financing + totals.company;
  const build = (
    label: string,
    detail: string,
    revenue: number,
    maintenance: number,
  ): ProjectionScenario => {
    const costs = maintenance + fixed;
    const profit = revenue - costs;
    return {
      label,
      detail,
      revenue,
      costs,
      profit,
      margin: revenue > 0 ? profit / revenue : 0,
    };
  };

  const list = [
    build(
      "Base — melhor caso",
      "Ocupação integral no horizonte, sem vacância",
      totals.revenue,
      totals.maintenance,
    ),
    ...SENSITIVITY.map((occ) =>
      build(
        `Ocupação ${Math.round(occ * 100)}%`,
        "Parte da frota parada: perde aluguel e poupa manutenção, mas o custo fixo permanece",
        totals.revenue * occ,
        totals.maintenance * occ,
      ),
    ),
  ];

  if (d.rate > 0) {
    list.push(
      build(
        "Ocupação integral, com inadimplência atual",
        `Faturamento reduzido pela taxa observada de ${(d.rate * 100).toFixed(1).replace(".", ",")}%`,
        totals.revenue * (1 - d.rate),
        totals.maintenance,
      ),
    );
  }
  return list;
}

function topCosts(
  items: { label: string; count: number; cost?: number }[],
): { label: string; cost: number; count: number }[] {
  return items
    .map((i) => ({ label: i.label, count: i.count, cost: i.cost ?? 0 }))
    .sort((a, b) => b.cost - a.cost || b.count - a.count)
    .slice(0, TOP_N);
}

function financingRows(d: DashboardData): {
  label: string;
  plate: string;
  monthly: number;
  remaining: number;
}[] {
  return d.vehicleRanking.flatMap((v) =>
    v.financings.map((f) => ({
      label: v.label,
      plate: v.plate,
      monthly: f.monthly,
      remaining: f.remaining,
    })),
  );
}
