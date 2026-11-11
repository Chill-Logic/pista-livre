import type { VehicleStatus } from "../vehicles/vehicle.entity";
import type { VehicleRepository } from "../vehicles/vehicle.repository";
import type { RentalRepository } from "../rentals/rental.repository";
import type { MaintenanceRepository } from "../maintenances/maintenance.repository";
import type { InspectionRepository } from "../inspections/inspection.repository";
import type { SupplierRepository } from "../suppliers/supplier.repository";
import type { DebtRepository } from "../debts/debt.repository";
import { debtCostTerms } from "../debts/debt-cost";
import type { ExchangeRateService } from "../exchange-rates/exchange-rate.service";
import { toBrl, type FxTable } from "../exchange-rates/fx";
import type { MonthlyCost } from "../suppliers/supplier.repository";
import { todayCalendarInBrasilia } from "../shared/date";
import { rentReferences, type RentReferenceSource } from "./rent-reference";

/** Σ of costs in reais (one with no rate yet weighs nothing). */
function sumBrl(table: FxTable, costs: MonthlyCost[]): number {
  const total = costs.reduce((sum, c) => sum + (toBrl(table, c.amount, c) ?? 0), 0);
  return Math.round(total * 100) / 100;
}

export interface NamedCount {
  key: string;
  label: string;
  count: number;
  cost?: number;
}

export interface CostByVehicle {
  vehicleId: string;
  label: string;
  plate: string;
  cost: number;
  count: number;
}

export interface MonthlyPoint {
  month: string; // YYYY-MM
  label: string; // "ago/26"
  maintenances: number;
  inspections: number;
  maintenanceCost: number;
}

export interface VehicleRankRow {
  vehicleId: string;
  label: string;
  plate: string;
  status: VehicleStatus;
  maintenanceCount: number;
  maintenanceCost: number;
  inspectionCount: number;
  lastMaintenance: Date | null;
  lastInspection: Date | null;
  currentKm: number | null;
  /** Real monthly cost of this vehicle's suppliers (active links). */
  supplierMonthly: number;
  /**
   * Parcelas que pesam neste veículo (R$/mês + meses restantes), para a
   * projeção. Vêm das DÍVIDAS marcadas como custo — o `Financing` legado, que
   * era a outra fonte, não existe mais.
   */
  financings: { monthly: number; remaining: number }[];
  /**
   * Preço normalizado em R$/semana: o da locação ATIVA, senão o da última
   * locação; nunca alugado, o da locação mais recente de um semelhante (mesmo
   * modelo e ano, mesmo modelo, mesma categoria). Null = sem preço algum.
   */
  weeklyRent: number | null;
  /** De onde veio o `weeklyRent` (null junto com ele). */
  weeklyRentSource: RentReferenceSource | null;
}

/** Worst-case maintenance base for the conservative projection. */
export interface ConservativeBase {
  worstVehicle: {
    label: string;
    plate: string;
    totalCost: number;
    months: number;
  } | null;
  monthlyPerVehicle: number; // worst vehicle's cost ÷ its active months
  fleetMonthly: number; // monthlyPerVehicle × fleet size
}

export interface DashboardData {
  generatedAt: Date;
  fleet: {
    total: number;
    available: number;
    rented: number;
    maintenance: number;
    inactive: number;
  };
  activeRentals: number;
  /** Σ active COMPANY suppliers (fixed monthly overhead). */
  companyMonthlySuppliers: number;
  /**
   * Σ das parcelas mensais de dívidas SEM veículo marcadas como custo — o
   * empréstimo que a operação paga todo mês. Soma ao overhead na projeção;
   * fica separado para a tela poder dizer de onde veio o número.
   */
  companyMonthlyDebts: number;
  conservative: ConservativeBase;
  maintenance: {
    totalCost: number;
    cost90d: number;
    count: number;
    count90d: number;
    avgCost: number;
    withoutCost: number;
    byType: NamedCount[];
    byService: NamedCount[];
    byProvider: NamedCount[];
    costByVehicle: CostByVehicle[];
  };
  inspections: {
    count: number;
    count90d: number;
    byLessee: number;
    byLessor: number;
  };
  monthly: MonthlyPoint[];
  vehicleRanking: VehicleRankRow[];
}

const MONTHS_PT = [
  "jan", "fev", "mar", "abr", "mai", "jun",
  "jul", "ago", "set", "out", "nov", "dez",
];

const MAINTENANCE_TYPE_LABELS: Record<string, string> = {
  PREVENTIVE: "Preventiva",
  CORRECTIVE: "Corretiva",
  REVISION: "Revisão",
  OTHER: "Outra",
};

const SERVICE_LABELS: Record<string, string> = {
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

function monthKey(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Calendar months between two dates, inclusive (min 1). */
function monthsBetween(a: Date, b: Date): number {
  const n =
    (b.getUTCFullYear() - a.getUTCFullYear()) * 12 +
    (b.getUTCMonth() - a.getUTCMonth()) +
    1;
  return Math.max(1, n);
}

/** Read-only aggregations for the management dashboard. */
export class AnalyticsService {
  constructor(
    private readonly vehicles: VehicleRepository,
    private readonly rentals: RentalRepository,
    private readonly maintenances: MaintenanceRepository,
    private readonly inspections: InspectionRepository,
    private readonly suppliers: SupplierRepository,
    private readonly debts: DebtRepository,
    private readonly fx: ExchangeRateService,
  ) {}

  async getDashboard(): Promise<DashboardData> {
    const [
      vehicles,
      rentals,
      maints,
      insps,
      companyCosts,
      vehicleCosts,
      allDebts,
      fxTable,
    ] = await Promise.all([
      this.vehicles.listAll(),
      this.rentals.listAll(),
      this.maintenances.listAll(),
      this.inspections.listAll(),
      this.suppliers.companyMonthlyCosts(),
      this.suppliers.vehicleMonthlyCosts(),
      this.debts.list(),
      this.fx.table(),
    ]);
    // Costs in another currency weigh in reais at today's rate (+ card surcharge).
    const companyMonthlySuppliers = sumBrl(fxTable, companyCosts);
    const vehicleSupplierMap = new Map(
      [...vehicleCosts].map(([vehicleId, costs]) => [vehicleId, sumBrl(fxTable, costs)]),
    );

    // Dívidas marcadas como custo entram na MESMA conta do financiamento: as de
    // veículo, na linha dele; as da empresa, no overhead. O que decide é o
    // `countsAsCost` de cada uma — ter veículo não basta (a dívida pode ser o
    // empréstimo que pagou um conserto, e não um custo recorrente da operação).
    const debtTerms = debtCostTerms(allDebts, todayCalendarInBrasilia());

    const activeRentals = rentals.filter((r) => r.status === "ACTIVE");

    // Aluguel semanal por veículo (semeia o simulador): a locação dele, ou a
    // mais recente de um veículo semelhante (ver rent-reference).
    const rentByVehicle = rentReferences(
      vehicles.map((v) => ({ id: v.id, modelId: v.model.id, year: v.year, categoryId: v.category.id })),
      rentals.map((r) => ({
        vehicleId: r.vehicle.id,
        status: r.status,
        startDate: r.startDate,
        rate: r.rate,
        ratePeriod: r.ratePeriod,
      })),
    );

    const now = new Date();
    const since90 = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);

    // --- Fleet ---
    const countStatus = (s: VehicleStatus) =>
      vehicles.filter((v) => v.status === s).length;
    const fleet = {
      total: vehicles.length,
      available: countStatus("AVAILABLE"),
      inContracting: countStatus("IN_CONTRACTING"),
      reserved: countStatus("RESERVED"),
      rented: countStatus("RENTED"),
      maintenance: countStatus("MAINTENANCE"),
      inactive: countStatus("INACTIVE"),
    };

    // --- Maintenance aggregates ---
    const withCost = maints.filter((m) => m.cost != null);
    const totalCost = withCost.reduce((s, m) => s + (m.cost ?? 0), 0);
    const cost90d = withCost
      .filter((m) => m.performedAt >= since90)
      .reduce((s, m) => s + (m.cost ?? 0), 0);

    const byTypeMap = new Map<string, { count: number; cost: number }>();
    for (const m of maints) {
      const e = byTypeMap.get(m.type) ?? { count: 0, cost: 0 };
      e.count++;
      e.cost += m.cost ?? 0;
      byTypeMap.set(m.type, e);
    }
    const byType: NamedCount[] = [...byTypeMap.entries()]
      .map(([key, v]) => ({
        key,
        label: MAINTENANCE_TYPE_LABELS[key] ?? key,
        count: v.count,
        cost: v.cost,
      }))
      .sort((a, b) => b.count - a.count);

    const byServiceMap = new Map<string, number>();
    for (const m of maints) {
      for (const s of m.services) {
        byServiceMap.set(s, (byServiceMap.get(s) ?? 0) + 1);
      }
    }
    const byService: NamedCount[] = [...byServiceMap.entries()]
      .map(([key, count]) => ({
        key,
        label: SERVICE_LABELS[key] ?? key,
        count,
      }))
      .sort((a, b) => b.count - a.count);

    const byProviderMap = new Map<string, { count: number; cost: number }>();
    for (const m of maints) {
      const p = m.provider?.trim();
      if (!p) continue;
      const e = byProviderMap.get(p) ?? { count: 0, cost: 0 };
      e.count++;
      e.cost += m.cost ?? 0;
      byProviderMap.set(p, e);
    }
    const byProvider: NamedCount[] = [...byProviderMap.entries()]
      .map(([key, v]) => ({ key, label: key, count: v.count, cost: v.cost }))
      .sort((a, b) => (b.cost ?? 0) - (a.cost ?? 0));

    // Per-vehicle maintenance totals (cost, count, first/last date).
    const perVehicle = new Map<
      string,
      { label: string; plate: string; cost: number; count: number; first: Date; last: Date }
    >();
    for (const m of maints) {
      const e = perVehicle.get(m.vehicleId);
      if (!e) {
        perVehicle.set(m.vehicleId, {
          label: m.vehicleLabel,
          plate: m.plate,
          cost: m.cost ?? 0,
          count: 1,
          first: m.performedAt,
          last: m.performedAt,
        });
      } else {
        e.cost += m.cost ?? 0;
        e.count++;
        if (m.performedAt < e.first) e.first = m.performedAt;
        if (m.performedAt > e.last) e.last = m.performedAt;
      }
    }

    const costByVehicle: CostByVehicle[] = [...perVehicle.entries()]
      .map(([vehicleId, v]) => ({
        vehicleId,
        label: v.label,
        plate: v.plate,
        cost: v.cost,
        count: v.count,
      }))
      .sort((a, b) => b.cost - a.cost);

    // --- Conservative maintenance base: the vehicle that spent the most,
    // divided by the months it took, then applied to the whole fleet. ---
    let worst: ConservativeBase["worstVehicle"] = null;
    let monthlyPerVehicle = 0;
    for (const v of perVehicle.values()) {
      if (v.cost <= 0) continue;
      const months = monthsBetween(v.first, v.last);
      const monthly = v.cost / months;
      if (monthly > monthlyPerVehicle) {
        monthlyPerVehicle = monthly;
        worst = { label: v.label, plate: v.plate, totalCost: v.cost, months };
      }
    }
    const conservative: ConservativeBase = {
      worstVehicle: worst,
      monthlyPerVehicle,
      fleetMonthly: monthlyPerVehicle * fleet.total,
    };

    // --- Inspections ---
    const insp90 = insps.filter((i) => i.createdAt >= since90).length;
    const byLessee = insps.filter((i) => i.performedBy === "LESSEE").length;
    const byLessor = insps.length - byLessee;

    // --- Monthly series (last 12 months) ---
    const monthly: MonthlyPoint[] = [];
    const idx = new Map<string, MonthlyPoint>();
    for (let k = 11; k >= 0; k--) {
      const dt = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - k, 1),
      );
      const key = monthKey(dt);
      const point: MonthlyPoint = {
        month: key,
        label: `${MONTHS_PT[dt.getUTCMonth()]}/${String(dt.getUTCFullYear()).slice(2)}`,
        maintenances: 0,
        inspections: 0,
        maintenanceCost: 0,
      };
      monthly.push(point);
      idx.set(key, point);
    }
    for (const m of maints) {
      const p = idx.get(monthKey(m.performedAt));
      if (p) {
        p.maintenances++;
        p.maintenanceCost += m.cost ?? 0;
      }
    }
    for (const i of insps) {
      const p = idx.get(monthKey(i.createdAt));
      if (p) p.inspections++;
    }

    // --- Per-vehicle ranking (maintenance-focused) ---
    const ranking: VehicleRankRow[] = vehicles
      .map((v) => {
        const vMaints = maints.filter((m) => m.vehicleId === v.id);
        const vInsps = insps.filter((i) => i.vehicleId === v.id);
        const maintenanceCost = vMaints.reduce((s, m) => s + (m.cost ?? 0), 0);
        const lastMaintenance = vMaints.reduce<Date | null>(
          (acc, m) => (!acc || m.performedAt > acc ? m.performedAt : acc),
          null,
        );
        const lastInspection = vInsps.reduce<Date | null>(
          (acc, i) => (!acc || i.createdAt > acc ? i.createdAt : acc),
          null,
        );
        let best: { km: number; at: Date } | null = null;
        for (const i of vInsps) {
          if (i.mileage != null && (!best || i.createdAt > best.at)) {
            best = { km: i.mileage, at: i.createdAt };
          }
        }
        for (const m of vMaints) {
          if (m.mileage != null && (!best || m.performedAt > best.at)) {
            best = { km: m.mileage, at: m.performedAt };
          }
        }
        return {
          vehicleId: v.id,
          label: `${v.brand.name} ${v.model.name}`,
          plate: v.plate,
          status: v.status,
          maintenanceCount: vMaints.length,
          maintenanceCost,
          inspectionCount: vInsps.length,
          lastMaintenance,
          lastInspection,
          currentKm: best?.km ?? null,
          supplierMonthly: vehicleSupplierMap.get(v.id) ?? 0,
          financings: (debtTerms.byVehicle.get(v.id) ?? []).map((t) => ({
            monthly: t.monthly,
            remaining: t.remaining,
          })),
          weeklyRent: rentByVehicle.get(v.id)?.weeklyRent ?? null,
          weeklyRentSource: rentByVehicle.get(v.id)?.source ?? null,
        };
      })
      .sort((a, b) => b.maintenanceCost - a.maintenanceCost);

    return {
      generatedAt: now,
      fleet,
      activeRentals: activeRentals.length,
      companyMonthlySuppliers,
      companyMonthlyDebts: debtTerms.companyMonthly,
      conservative,
      maintenance: {
        totalCost,
        cost90d,
        count: maints.length,
        count90d: maints.filter((m) => m.performedAt >= since90).length,
        avgCost: withCost.length ? totalCost / withCost.length : 0,
        withoutCost: maints.length - withCost.length,
        byType,
        byService,
        byProvider,
        costByVehicle,
      },
      inspections: {
        count: insps.length,
        count90d: insp90,
        byLessee,
        byLessor,
      },
      monthly,
      vehicleRanking: ranking,
    };
  }
}
