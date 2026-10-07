import type { ProjectionLine, ProjectionTotals } from "./projection";

/** Uma leitura alternativa do mesmo cenário (ocupação menor, inadimplência). */
export interface ProjectionScenario {
  label: string;
  detail: string;
  revenue: number;
  costs: number;
  profit: number;
  margin: number;
}

export interface ProjectionDelinquency {
  hasData: boolean;
  overdueAmount: number;
  overdueCount: number;
  pendingAmount: number;
  pendingCount: number;
  paidCount: number;
  lateCount: number;
  avgDaysLate: number;
  /** Vencido ÷ (vencido + a vencer). */
  rate: number;
}

/**
 * Tudo que o relatório do contador mostra, já resolvido — a função de HTML só
 * formata. Separado do serviço para que o conteúdo do relatório possa ser
 * conferido (e um dia testado) sem subir o Chromium.
 */
export interface ProjectionReportModel {
  generatedAtLabel: string;
  generatedBy: string;
  months: number;
  company: { legalName: string; document: string } | null;

  totals: ProjectionTotals;
  fleet: { total: number; active: number };
  avgWeeklyRent: number;
  /** Veículos alugados necessários para cobrir o custo fixo (null se nunca cobre). */
  breakEven: number | null;

  maintenanceBase: {
    monthlyPerVehicle: number;
    worst: {
      label: string;
      plate: string;
      totalCost: number;
      months: number;
    } | null;
  };
  /** Média mensal REALIZADA de manutenção (contraponto à premissa pessimista). */
  realMaintenanceMonthlyAvg: number;
  /** Há manutenção lançada? Sem isso o histórico inteiro vira ruído e sai. */
  hasMaintenanceHistory: boolean;

  expenses: { label: string; total: number }[];
  scenarios: ProjectionScenario[];
  delinquency: ProjectionDelinquency;

  monthly: {
    label: string;
    maintenances: number;
    inspections: number;
    maintenanceCost: number;
  }[];
  maintenanceSummary: {
    totalCost: number;
    cost90d: number;
    count: number;
    count90d: number;
    avgCost: number;
    withoutCost: number;
  };
  inspectionCount: number;
  byService: { label: string; cost: number; count: number }[];
  byProvider: { label: string; cost: number; count: number }[];

  /** Só o que movimenta dinheiro — veículo sem tarifa nem custo não diz nada. */
  vehicles: ProjectionLine[];
  /** Quantos ficaram de fora da tabela por não movimentarem nada. */
  idleVehicles: number;
  extraCount: number;
  financings: {
    label: string;
    plate: string;
    monthly: number;
    remaining: number;
  }[];
  financingMonthlyTotal: number;
  financingOutstanding: number;
}
