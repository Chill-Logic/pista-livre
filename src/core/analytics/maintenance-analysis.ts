/**
 * Análise de manutenção: o custo das manutenções cortado por qualquer
 * dimensão (veículo, modelo, ano, cliente, locação, mês, tempo de locação, tipo,
 * serviço, oficina, dono do veículo, quem pagou) e medido por quatro réguas:
 * custo total, R$ por veículo-mês, R$ por km e % da receita.
 *
 * Pura: recebe os fatos já buscados e só classifica e soma (em centavos).
 *
 * A conta é feita DIA A DIA por veículo: cada dia em que o veículo estava na frota
 * vira um "veículo-dia", que sabe a locação que estava rodando (ou nenhuma) e
 * quantos km o veículo andou nele (o km entre duas leituras do odômetro é
 * espalhado igualmente pelos dias entre elas). Assim toda dimensão que reparte
 * a frota (veículo, modelo, cliente, mês…) tem o seu próprio denominador. As que
 * descrevem a manutenção (tipo, serviço, oficina, quem pagou) não repartem a
 * frota: o denominador delas é o da frota inteira no período.
 */
import { fromCents, toCents } from "./customer-result";
import type { MaintenancePayer } from "../maintenances/maintenance-payer";

export const ANALYSIS_DIMENSIONS = [
  "vehicle",
  "model",
  "year",
  "owner",
  "customer",
  "rental",
  "month",
  "tenure",
  "type",
  "service",
  "provider",
  "payer",
] as const;
export type AnalysisDimension = (typeof ANALYSIS_DIMENSIONS)[number];

/** Dimensões que descrevem a manutenção (não repartem a frota). */
const ATTRIBUTE_DIMENSIONS: ReadonlySet<AnalysisDimension> = new Set([
  "type",
  "service",
  "provider",
  "payer",
]);

export const isFleetWideDimension = (d: AnalysisDimension) => ATTRIBUTE_DIMENSIONS.has(d);

// Who paid: derived in ONE place (core/maintenances/maintenance-payer.ts).
export type { MaintenancePayer };

export interface AnalysisVehicle {
  id: string;
  /** "Honda CG 160". */
  label: string;
  plate: string;
  modelId: string;
  year: number;
  /** Parceiro dono (null = a empresa). */
  ownerId: string | null;
  ownerName: string | null;
  /** Desde quando está na frota (dia). */
  inFleetFrom: Date;
  /** Até quando (null = segue na frota). */
  inFleetTo: Date | null;
}

export interface AnalysisRental {
  id: string;
  code: string;
  vehicleId: string;
  customerId: string;
  customerName: string;
  /** Retirada (ou início). */
  from: Date;
  /** Fim (null = rodando). */
  to: Date | null;
}

export interface AnalysisMaintenance {
  id: string;
  vehicleId: string;
  rentalId: string | null;
  performedAt: Date;
  type: string;
  services: string[];
  cost: number | null;
  provider: string | null;
  description: string | null;
  payer: MaintenancePayer;
}

/** Dinheiro recebido numa locação (aluguel, sem caução). */
export interface AnalysisRevenue {
  rentalId: string;
  paidAt: Date;
  amount: number;
}

/** Uma leitura do odômetro (manutenção ou vistoria). */
export interface AnalysisReading {
  vehicleId: string;
  at: Date;
  km: number;
}

export interface MaintenanceAnalysisInput {
  dimension: AnalysisDimension | null;
  /** Dias YYYY-MM-DD, as duas pontas incluídas. */
  from: string;
  to: string;
  vehicles: readonly AnalysisVehicle[];
  rentals: readonly AnalysisRental[];
  maintenances: readonly AnalysisMaintenance[];
  revenues: readonly AnalysisRevenue[];
  readings: readonly AnalysisReading[];
  /** Só esta chave: devolve também as manutenções por trás dela. */
  groupKey?: string | null;
}

export interface AnalysisMeasures {
  /** Manutenções (no serviço, cada uma conta uma vez em cada serviço dela). */
  count: number;
  /** Manutenções sem valor informado. */
  withoutCost: number;
  cost: number;
  /** Meses de veículo na frota (veículo-dias ÷ 30,4375), 2 casas. */
  fleetMonths: number;
  /** cost ÷ fleetMonths (null sem exposição). */
  costPerVehicleMonth: number | null;
  /** Km rodados medidos pelo odômetro. */
  km: number;
  /** Custo das manutenções feitas em dias com km medido (numerador do R$/km). */
  kmCost: number;
  /** Manutenções que entraram no R$/km. */
  kmCount: number;
  costPerKm: number | null;
  /** Receita das locações (sem caução) recebida no período. */
  revenue: number;
  /** cost ÷ revenue, em % com 1 casa (null sem receita). */
  revenueShare: number | null;
}

export interface AnalysisRow extends AnalysisMeasures {
  key: string;
  label: string;
  /** Linha de apoio (placa, cliente da locação…). */
  detail: string | null;
  /** Para abrir o registro de origem. */
  link: { kind: "vehicle" | "customer" | "rental"; id: string } | null;
}

export interface AnalysisMaintenanceItem {
  id: string;
  performedAt: Date;
  vehicleLabel: string;
  plate: string;
  type: string;
  services: string[];
  cost: number | null;
  provider: string | null;
  description: string | null;
  payer: MaintenancePayer;
  rentalCode: string | null;
  customerName: string | null;
}

export interface MaintenanceAnalysis {
  dimension: AnalysisDimension | null;
  from: string;
  to: string;
  /** As réguas da frota inteira no período. */
  totals: AnalysisMeasures;
  rows: AnalysisRow[];
  /** O denominador das linhas é o da frota inteira (tipo, serviço…). */
  fleetWide: boolean;
  /** Veículos com km medido no período / veículos na frota no período. */
  kmCoverage: { vehicles: number; withKm: number };
  /** Só com `groupKey`. */
  maintenances?: AnalysisMaintenanceItem[];
}

// ---------------------------------------------------------------- labels ---

export const MAINTENANCE_TYPE_LABELS: Record<string, string> = {
  PREVENTIVE: "Preventiva",
  CORRECTIVE: "Corretiva",
  REVISION: "Revisão",
  OTHER: "Outra",
};

export const MAINTENANCE_SERVICE_LABELS: Record<string, string> = {
  FLUIDS: "Troca de fluidos",
  PARTS: "Substituição de peças",
  TIRES: "Pneus",
  BRAKES: "Freios",
  SUSPENSION: "Suspensão",
  ELECTRICAL: "Parte elétrica",
  REVISION: "Revisão geral",
  BODYWORK: "Funilaria/pintura",
  OTHER: "Outros",
};

export const MAINTENANCE_PAYER_LABELS: Record<MaintenancePayer, string> = {
  COMPANY: "Empresa",
  CUSTOMER_REIMBURSED: "Cliente, reembolsado",
  CUSTOMER_PENDING: "Cliente, reembolso em análise",
  CUSTOMER_NOT_REIMBURSED: "Cliente, sem reembolso",
};

const PAYER_ORDER: MaintenancePayer[] = [
  "COMPANY",
  "CUSTOMER_REIMBURSED",
  "CUSTOMER_PENDING",
  "CUSTOMER_NOT_REIMBURSED",
];

export const TENURE_BUCKETS = [
  { key: "m1", label: "1º mês", min: 0 },
  { key: "m2_3", label: "2º e 3º mês", min: 1 },
  { key: "m4_6", label: "4º ao 6º mês", min: 3 },
  { key: "m7_12", label: "7º ao 12º mês", min: 6 },
  { key: "m13", label: "Mais de 1 ano", min: 12 },
] as const;

export const NONE_KEY = "none";
const NO_RENTAL_LABEL = "Sem locação (veículo parado)";
const MONTHS_PT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

// ------------------------------------------------------------------ days ---

const DAY_MS = 24 * 60 * 60 * 1000;
const dayKey = (d: Date) => d.toISOString().slice(0, 10);
const dayNum = (key: string) => Math.floor(Date.parse(`${key}T00:00:00Z`) / DAY_MS);
const numDay = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10);
const AVG_MONTH_DAYS = 30.4375;

/** Meses de calendário completos entre o início da locação e o dia. */
function monthsInto(fromKey: string, dayK: string): number {
  const [fy, fm, fd] = fromKey.split("-").map(Number);
  const [y, m, d] = dayK.split("-").map(Number);
  let months = (y - fy) * 12 + (m - fm);
  if (d < fd) months--;
  return Math.max(0, months);
}

function tenureKey(rental: AnalysisRental | null, dayK: string): string {
  if (!rental) return NONE_KEY;
  const months = monthsInto(dayKey(rental.from), dayK);
  let key: string = TENURE_BUCKETS[0].key;
  for (const b of TENURE_BUCKETS) if (months >= b.min) key = b.key;
  return key;
}

const monthLabel = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return `${MONTHS_PT[m - 1]}/${String(y).slice(2)}`;
};

/** Período padrão: os últimos 12 meses (do dia 1º de 11 meses atrás até hoje). */
export function defaultAnalysisPeriod(todayKey: string): { from: string; to: string } {
  const [y, m] = todayKey.split("-").map(Number);
  const start = new Date(Date.UTC(y, m - 1 - 11, 1));
  return { from: dayKey(start), to: todayKey };
}

/** Período mais longo aceito (anos), para a conta dia a dia não pesar. */
export const MAX_ANALYSIS_YEARS = 6;

/** Valida o período; devolve a mensagem do erro ou null. */
export function analysisPeriodError(from: string, to: string): string | null {
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  if (!iso.test(from) || !iso.test(to) || Number.isNaN(dayNum(from)) || Number.isNaN(dayNum(to))) {
    return "Período inválido";
  }
  if (from > to) return "O início do período vem depois do fim";
  if (dayNum(to) - dayNum(from) > MAX_ANALYSIS_YEARS * 366) {
    return `Escolha um período de até ${MAX_ANALYSIS_YEARS} anos`;
  }
  return null;
}

// ----------------------------------------------------------------- accum ---

interface Acc {
  count: number;
  withoutCost: number;
  cost: number; // centavos
  vehicleDays: number;
  km: number;
  kmCost: number; // centavos
  kmCount: number;
  revenue: number; // centavos
}
const emptyAcc = (): Acc => ({
  count: 0, withoutCost: 0, cost: 0, vehicleDays: 0, km: 0, kmCost: 0, kmCount: 0, revenue: 0,
});

function measures(a: Acc): AnalysisMeasures {
  const fleetMonths = Math.round((a.vehicleDays / AVG_MONTH_DAYS) * 100) / 100;
  const km = Math.round(a.km);
  const cost = fromCents(a.cost);
  return {
    count: a.count,
    withoutCost: a.withoutCost,
    cost,
    fleetMonths,
    costPerVehicleMonth:
      a.vehicleDays > 0 ? Math.round((a.cost / (a.vehicleDays / AVG_MONTH_DAYS))) / 100 : null,
    km,
    kmCost: fromCents(a.kmCost),
    kmCount: a.kmCount,
    costPerKm: km > 0 ? Math.round((a.kmCost / km)) / 100 : null,
    revenue: fromCents(a.revenue),
    revenueShare: a.revenue > 0 ? Math.round((a.cost / a.revenue) * 1000) / 10 : null,
  };
}

// -------------------------------------------------------------- the math ---

export function analyzeMaintenance(input: MaintenanceAnalysisInput): MaintenanceAnalysis {
  const { dimension } = input;
  const p0 = dayNum(input.from);
  const p1 = dayNum(input.to);
  const vehicles = new Map(input.vehicles.map((v) => [v.id, v]));
  const rentals = new Map(input.rentals.map((r) => [r.id, r]));

  // Locações por veículo, a mais recente primeiro (sobreposição: vale a mais nova).
  const rentalsByVehicle = new Map<string, AnalysisRental[]>();
  for (const r of input.rentals) {
    const list = rentalsByVehicle.get(r.vehicleId) ?? [];
    list.push(r);
    rentalsByVehicle.set(r.vehicleId, list);
  }
  for (const list of rentalsByVehicle.values()) list.sort((a, b) => +b.from - +a.from);
  const rentalOn = (vehicleId: string, dayN: number): AnalysisRental | null => {
    for (const r of rentalsByVehicle.get(vehicleId) ?? []) {
      const from = dayNum(dayKey(r.from));
      const to = r.to ? dayNum(dayKey(r.to)) : Infinity;
      if (dayN >= from && dayN <= to) return r;
    }
    return null;
  };

  // Km por veículo-dia: o km entre duas leituras é espalhado pelos dias entre elas.
  const kmByVehicleDay = new Map<string, Map<number, number>>();
  const readingsByVehicle = new Map<string, Map<number, number>>();
  for (const r of input.readings) {
    if (!Number.isFinite(r.km) || r.km <= 0) continue;
    const byDay = readingsByVehicle.get(r.vehicleId) ?? new Map<number, number>();
    const d = dayNum(dayKey(r.at));
    byDay.set(d, Math.max(byDay.get(d) ?? 0, r.km));
    readingsByVehicle.set(r.vehicleId, byDay);
  }
  for (const [vehicleId, byDay] of readingsByVehicle) {
    const points = [...byDay.entries()].sort((a, b) => a[0] - b[0]);
    const days = new Map<number, number>();
    for (let i = 1; i < points.length; i++) {
      const [d1, k1] = points[i - 1];
      const [d2, k2] = points[i];
      if (k2 < k1) continue; // odômetro trocado ou digitado errado: trecho fora
      const perDay = (k2 - k1) / (d2 - d1);
      if (!days.has(d1)) days.set(d1, 0);
      for (let d = d1 + 1; d <= d2; d++) days.set(d, (days.get(d) ?? 0) + perDay);
    }
    if (days.size) kmByVehicleDay.set(vehicleId, days);
  }

  const resolveRental = (m: { vehicleId: string; rentalId: string | null }, dayN: number) =>
    (m.rentalId ? rentals.get(m.rentalId) : undefined) ?? rentalOn(m.vehicleId, dayN);

  /** Chave da fatia da frota (veículo-dia) na dimensão; null = dimensão da frota inteira. */
  const sliceKey = (
    vehicle: AnalysisVehicle,
    dayK: string,
    rental: AnalysisRental | null,
  ): string | null => {
    switch (dimension) {
      case "vehicle": return vehicle.id;
      case "model": return vehicle.modelId;
      case "year": return String(vehicle.year);
      case "owner": return vehicle.ownerId ?? NONE_KEY;
      case "customer": return rental?.customerId ?? NONE_KEY;
      case "rental": return rental?.id ?? NONE_KEY;
      case "month": return dayK.slice(0, 7);
      case "tenure": return tenureKey(rental, dayK);
      default: return null;
    }
  };

  /** Chaves da manutenção na dimensão (serviço: uma por serviço). */
  const maintenanceKeys = (m: AnalysisMaintenance, vehicle: AnalysisVehicle, dayK: string, rental: AnalysisRental | null): string[] => {
    switch (dimension) {
      case "type": return [m.type];
      case "service": return m.services.length ? [...new Set(m.services)] : [NONE_KEY];
      case "provider": return [m.provider?.trim() || NONE_KEY];
      case "payer": return [m.payer];
      case null: return ["all"];
      default: return [sliceKey(vehicle, dayK, rental)!];
    }
  };

  const totals = emptyAcc();
  const groups = new Map<string, Acc>();
  const group = (key: string) => {
    let a = groups.get(key);
    if (!a) groups.set(key, (a = emptyAcc()));
    return a;
  };
  const fleetWide = dimension == null || isFleetWideDimension(dimension);

  // 1) Exposição: veículo-dias e km.
  let fleetVehicles = 0;
  let withKm = 0;
  for (const v of input.vehicles) {
    const start = Math.max(p0, dayNum(dayKey(v.inFleetFrom)));
    const end = Math.min(p1, v.inFleetTo ? dayNum(dayKey(v.inFleetTo)) : p1);
    if (end < start) continue;
    fleetVehicles++;
    const kmDays = kmByVehicleDay.get(v.id);
    let vehicleKm = 0;
    for (let d = start; d <= end; d++) {
      const km = kmDays?.get(d) ?? 0;
      vehicleKm += km;
      totals.vehicleDays++;
      totals.km += km;
      if (!fleetWide) {
        const a = group(sliceKey(v, numDay(d), rentalOn(v.id, d))!);
        a.vehicleDays++;
        a.km += km;
      }
    }
    if (vehicleKm > 0) withKm++;
  }

  // 2) Manutenções do período.
  const items: AnalysisMaintenanceItem[] = [];
  for (const m of input.maintenances) {
    const dayK = dayKey(m.performedAt);
    const dayN = dayNum(dayK);
    if (dayN < p0 || dayN > p1) continue;
    const vehicle = vehicles.get(m.vehicleId);
    if (!vehicle) continue;
    const rental = resolveRental(m, dayN);
    const cents = m.cost != null ? toCents(m.cost) : 0;
    const kmKnown = kmByVehicleDay.get(m.vehicleId)?.has(dayN) ?? false;
    const add = (a: Acc, share: number) => {
      a.count++;
      if (m.cost == null) a.withoutCost++;
      a.cost += share;
      if (kmKnown) {
        a.kmCost += share;
        a.kmCount++;
      }
    };
    add(totals, cents);
    const keys = maintenanceKeys(m, vehicle, dayK, rental);
    // Serviço: o custo da manutenção é dividido igualmente entre os serviços dela.
    const base = Math.floor(cents / keys.length);
    keys.forEach((key, i) => {
      const share = base + (i < cents - base * keys.length ? 1 : 0);
      add(group(key), share);
    });
    if (input.groupKey != null && keys.includes(input.groupKey)) {
      items.push({
        id: m.id,
        performedAt: m.performedAt,
        vehicleLabel: vehicle.label,
        plate: vehicle.plate,
        type: m.type,
        services: m.services,
        cost: m.cost,
        provider: m.provider,
        description: m.description,
        payer: m.payer,
        rentalCode: rental?.code ?? null,
        customerName: rental?.customerName ?? null,
      });
    }
  }

  // 3) Receita recebida no período (aluguel das locações, sem caução).
  for (const r of input.revenues) {
    const dayK = dayKey(r.paidAt);
    const dayN = dayNum(dayK);
    if (dayN < p0 || dayN > p1) continue;
    const rental = rentals.get(r.rentalId);
    const vehicle = rental ? vehicles.get(rental.vehicleId) : undefined;
    if (!rental || !vehicle) continue;
    const cents = toCents(r.amount);
    totals.revenue += cents;
    if (!fleetWide) group(sliceKey(vehicle, dayK, rental)!).revenue += cents;
  }

  // Dimensão da frota inteira: o denominador de cada linha é o da frota.
  if (fleetWide) {
    for (const a of groups.values()) {
      a.vehicleDays = totals.vehicleDays;
      a.km = totals.km;
      a.revenue = totals.revenue;
    }
  }

  const rows: AnalysisRow[] =
    dimension == null
      ? []
      : [...groups.entries()]
          .filter(([, a]) => a.count > 0 || a.revenue > 0 || (!fleetWide && a.vehicleDays > 0))
          .map(([key, a]) => ({ key, ...describe(dimension, key, vehicles, rentals, input), ...measures(a) }));
  sortRows(dimension, rows);

  return {
    dimension,
    from: input.from,
    to: input.to,
    totals: measures(totals),
    rows,
    fleetWide,
    kmCoverage: { vehicles: fleetVehicles, withKm },
    ...(input.groupKey != null
      ? { maintenances: items.sort((a, b) => +b.performedAt - +a.performedAt) }
      : {}),
  };
}

function describe(
  dimension: AnalysisDimension,
  key: string,
  vehicles: Map<string, AnalysisVehicle>,
  rentals: Map<string, AnalysisRental>,
  input: MaintenanceAnalysisInput,
): Pick<AnalysisRow, "label" | "detail" | "link"> {
  const none = (label: string) => ({ label, detail: null, link: null });
  switch (dimension) {
    case "vehicle": {
      const v = vehicles.get(key);
      return { label: v?.plate ?? key, detail: v?.label ?? null, link: { kind: "vehicle", id: key } };
    }
    case "model": {
      const sample = input.vehicles.filter((v) => v.modelId === key);
      return {
        label: sample[0]?.label ?? key,
        detail: `${sample.length} ${sample.length === 1 ? "veículo" : "veículos"}`,
        link: null,
      };
    }
    case "year": return none(key);
    case "owner": {
      if (key === NONE_KEY) return none("Empresa");
      const v = input.vehicles.find((x) => x.ownerId === key);
      return none(v?.ownerName ?? "Parceiro");
    }
    case "customer": {
      if (key === NONE_KEY) return none(NO_RENTAL_LABEL);
      const r = input.rentals.find((x) => x.customerId === key);
      return { label: r?.customerName ?? "Cliente", detail: null, link: { kind: "customer", id: key } };
    }
    case "rental": {
      if (key === NONE_KEY) return none(NO_RENTAL_LABEL);
      const r = rentals.get(key);
      const plate = r ? vehicles.get(r.vehicleId)?.plate : undefined;
      return {
        label: r?.code ?? key,
        detail: [r?.customerName, plate].filter(Boolean).join(" · ") || null,
        link: { kind: "rental", id: key },
      };
    }
    case "month": return none(monthLabel(key));
    case "tenure": {
      if (key === NONE_KEY) return none(NO_RENTAL_LABEL);
      return none(TENURE_BUCKETS.find((b) => b.key === key)?.label ?? key);
    }
    case "type": return none(MAINTENANCE_TYPE_LABELS[key] ?? key);
    case "service": return none(key === NONE_KEY ? "Serviço não informado" : MAINTENANCE_SERVICE_LABELS[key] ?? key);
    case "provider": return none(key === NONE_KEY ? "Oficina não informada" : key);
    case "payer": return none(MAINTENANCE_PAYER_LABELS[key as MaintenancePayer] ?? key);
  }
}

/** Mês e tempo de locação seguem a ordem natural; o resto, maior custo primeiro. */
function sortRows(dimension: AnalysisDimension | null, rows: AnalysisRow[]) {
  const last = (r: AnalysisRow) => (r.key === NONE_KEY ? 1 : 0);
  if (dimension === "month") rows.sort((a, b) => a.key.localeCompare(b.key));
  else if (dimension === "tenure") {
    const order = (k: string) => {
      const i = TENURE_BUCKETS.findIndex((b) => b.key === k);
      return i < 0 ? 99 : i;
    };
    rows.sort((a, b) => order(a.key) - order(b.key));
  } else if (dimension === "payer") {
    rows.sort((a, b) => PAYER_ORDER.indexOf(a.key as MaintenancePayer) - PAYER_ORDER.indexOf(b.key as MaintenancePayer));
  } else if (dimension === "year") rows.sort((a, b) => b.key.localeCompare(a.key));
  else rows.sort((a, b) => last(a) - last(b) || b.cost - a.cost || a.label.localeCompare(b.label, "pt-BR"));
}
