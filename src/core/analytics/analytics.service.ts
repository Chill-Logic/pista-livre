import type { RatePeriod, VehicleStatus } from "../vehicles/vehicle.entity";
import type { VehicleRepository } from "../vehicles/vehicle.repository";
import type { RentalRepository } from "../rentals/rental.repository";
import type { MaintenanceRepository } from "../maintenances/maintenance.repository";
import type { InspectionRepository } from "../inspections/inspection.repository";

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
  rentalCount: number;
  revenue: number; // accrued rental revenue
  maintenanceCount: number;
  maintenanceCost: number;
  result: number; // revenue − maintenance cost (lucro/prejuízo)
  /** Maintenance cost as a share of revenue (null when no revenue yet). */
  maintenanceRatio: number | null;
  inspectionCount: number;
  lastMaintenance: Date | null;
  lastInspection: Date | null;
  currentKm: number | null;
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
  /** Recurring revenue from active rentals, normalised to a month. */
  monthlyRevenue: number;
  /** Recent maintenance run-rate (avg/month over the last 90 days). */
  monthlyMaintenance: number;
  /** Accrued rental revenue to date (rentals that actually ran). */
  revenueTotal: number;
  /** revenueTotal − all-time maintenance cost. */
  resultTotal: number;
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
    byLessee: number; // done by the customer
    byLessor: number; // done by staff
  };
  monthly: MonthlyPoint[];
  vehicleRanking: VehicleRankRow[];
}

// Normalise a recurring rate to a monthly figure for revenue estimates.
const MONTHLY_FACTOR: Record<RatePeriod, number> = {
  DAILY: 30,
  WEEKLY: 52 / 12,
  MONTHLY: 1,
  YEARLY: 1 / 12,
};

// Days in each billing period, to turn a rate into a per-day figure.
const PERIOD_DAYS: Record<RatePeriod, number> = {
  DAILY: 1,
  WEEKLY: 7,
  MONTHLY: 30,
  YEARLY: 365,
};
const DAY_MS = 24 * 60 * 60 * 1000;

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

/** Read-only aggregations for the management dashboard. */
export class AnalyticsService {
  constructor(
    private readonly vehicles: VehicleRepository,
    private readonly rentals: RentalRepository,
    private readonly maintenances: MaintenanceRepository,
    private readonly inspections: InspectionRepository,
  ) {}

  async getDashboard(): Promise<DashboardData> {
    const [vehicles, activeRentals, allRentals, maints, insps] =
      await Promise.all([
        this.vehicles.listAll(),
        this.rentals.listActive(),
        this.rentals.listAll(),
        this.maintenances.listAll(),
        this.inspections.listAll(),
      ]);

    const now = new Date();
    const since90 = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);

    // Accrued revenue per rental: only rentals that actually ran (active/returned),
    // pro-rated by elapsed days at the rate's per-day value.
    const revenueByVehicle = new Map<string, number>();
    const rentalCountByVehicle = new Map<string, number>();
    let revenueTotal = 0;
    for (const r of allRentals) {
      if (r.status !== "ACTIVE" && r.status !== "RETURNED") continue;
      const end = r.endDate ?? now;
      const days = Math.max(0, (end.getTime() - r.startDate.getTime()) / DAY_MS);
      const perDay = r.rate / PERIOD_DAYS[r.ratePeriod];
      const revenue = perDay * days;
      revenueTotal += revenue;
      revenueByVehicle.set(
        r.vehicle.id,
        (revenueByVehicle.get(r.vehicle.id) ?? 0) + revenue,
      );
      rentalCountByVehicle.set(
        r.vehicle.id,
        (rentalCountByVehicle.get(r.vehicle.id) ?? 0) + 1,
      );
    }

    // --- Fleet ---
    const countStatus = (s: VehicleStatus) =>
      vehicles.filter((v) => v.status === s).length;
    const fleet = {
      total: vehicles.length,
      available: countStatus("AVAILABLE"),
      rented: countStatus("RENTED"),
      maintenance: countStatus("MAINTENANCE"),
      inactive: countStatus("INACTIVE"),
    };

    const monthlyRevenue = activeRentals.reduce(
      (sum, r) => sum + r.rate * MONTHLY_FACTOR[r.ratePeriod],
      0,
    );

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

    const costByVehMap = new Map<
      string,
      { label: string; plate: string; cost: number; count: number }
    >();
    for (const m of maints) {
      const e = costByVehMap.get(m.vehicleId) ?? {
        label: m.vehicleLabel,
        plate: m.plate,
        cost: 0,
        count: 0,
      };
      e.cost += m.cost ?? 0;
      e.count++;
      costByVehMap.set(m.vehicleId, e);
    }
    const costByVehicle: CostByVehicle[] = [...costByVehMap.entries()]
      .map(([vehicleId, v]) => ({ vehicleId, ...v }))
      .sort((a, b) => b.cost - a.cost);

    // --- Inspections ---
    const insp90 = insps.filter((i) => i.createdAt >= since90).length;
    const byLessee = insps.filter((i) => i.performedBy === "LESSEE").length;
    const byLessor = insps.length - byLessee;

    // --- Monthly series (last 12 months) ---
    const monthly: MonthlyPoint[] = [];
    const idx = new Map<string, MonthlyPoint>();
    for (let k = 11; k >= 0; k--) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - k, 1));
      const key = monthKey(d);
      const point: MonthlyPoint = {
        month: key,
        label: `${MONTHS_PT[d.getUTCMonth()]}/${String(d.getUTCFullYear()).slice(2)}`,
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

    // --- Per-vehicle ranking ---
    const ranking: VehicleRankRow[] = vehicles.map((v) => {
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
      // Current km: latest reading across inspections (createdAt) and
      // maintenances (performedAt); records without km are ignored.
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
      const revenue = revenueByVehicle.get(v.id) ?? 0;
      return {
        vehicleId: v.id,
        label: `${v.brand.name} ${v.model.name}`,
        plate: v.plate,
        status: v.status,
        rentalCount: rentalCountByVehicle.get(v.id) ?? 0,
        revenue,
        maintenanceCount: vMaints.length,
        maintenanceCost,
        result: revenue - maintenanceCost,
        maintenanceRatio: revenue > 0 ? maintenanceCost / revenue : null,
        inspectionCount: vInsps.length,
        lastMaintenance,
        lastInspection,
        currentKm: best?.km ?? null,
      };
    });
    // Worst result first — surfaces vehicles that need attention.
    ranking.sort((a, b) => a.result - b.result);

    return {
      generatedAt: now,
      fleet,
      activeRentals: activeRentals.length,
      monthlyRevenue,
      monthlyMaintenance: cost90d / 3, // avg/month over the last 90 days
      revenueTotal,
      resultTotal: revenueTotal - totalCost,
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
