import { Prisma, type PrismaClient } from "@prisma/client";
import type {
  Maintenance,
  MaintenanceType,
} from "@/core/maintenances/maintenance.entity";
import type { MaintenancePaidBy } from "@/core/maintenances/maintenance-payer";
import type {
  CreateMaintenanceData,
  MaintenanceListItem,
  MaintenanceRepository,
  UpdateMaintenanceData,
} from "@/core/maintenances/maintenance.repository";

type Row = Prisma.MaintenanceGetPayload<Record<string, never>>;

function toEntity(row: Row): Maintenance {
  return {
    id: row.id,
    vehicleId: row.vehicleId,
    rentalId: row.rentalId,
    type: row.type as MaintenanceType,
    performedAt: row.performedAt,
    services: row.services,
    serviceDetails:
      (row.serviceDetails as Record<string, string> | null) ?? null,
    mileage: row.mileage,
    cost: row.cost ? row.cost.toNumber() : null,
    provider: row.provider,
    description: row.description,
    performedByUserId: row.performedByUserId,
    performedByCustomerId: row.performedByCustomerId,
    paidBy: row.paidBy as MaintenancePaidBy,
    createdAt: row.createdAt,
  };
}

export class PrismaMaintenanceRepository implements MaintenanceRepository {
  constructor(private readonly db: PrismaClient) {}

  async create(data: CreateMaintenanceData): Promise<Maintenance> {
    const { serviceDetails, ...rest } = data;
    const row = await this.db.maintenance.create({
      data: {
        ...rest,
        serviceDetails: serviceDetails ?? Prisma.DbNull,
      },
    });
    return toEntity(row);
  }

  async update(
    id: string,
    data: UpdateMaintenanceData,
  ): Promise<Maintenance> {
    const { serviceDetails, ...rest } = data;
    const row = await this.db.maintenance.update({
      where: { id },
      data: {
        ...rest,
        serviceDetails: serviceDetails ?? Prisma.DbNull,
      },
    });
    return toEntity(row);
  }

  async findById(id: string): Promise<Maintenance | null> {
    const row = await this.db.maintenance.findUnique({ where: { id } });
    return row ? toEntity(row) : null;
  }

  async findByIds(ids: string[]): Promise<Maintenance[]> {
    if (ids.length === 0) return [];
    const rows = await this.db.maintenance.findMany({
      where: { id: { in: ids } },
    });
    return rows.map(toEntity);
  }

  async listByVehicle(vehicleId: string): Promise<Maintenance[]> {
    const rows = await this.db.maintenance.findMany({
      where: { vehicleId },
      orderBy: { performedAt: "desc" },
    });
    return rows.map(toEntity);
  }

  async listByRental(rentalId: string): Promise<Maintenance[]> {
    const rows = await this.db.maintenance.findMany({
      where: { rentalId },
      orderBy: { performedAt: "desc" },
    });
    return rows.map(toEntity);
  }

  async latestMileageReading(
    vehicleId: string,
  ): Promise<{ mileage: number; at: Date } | null> {
    // Latest maintenance THAT HAS a km (a recent one without km is ignored).
    const row = await this.db.maintenance.findFirst({
      where: { vehicleId, mileage: { not: null } },
      orderBy: { performedAt: "desc" },
      select: { mileage: true, performedAt: true },
    });
    return row?.mileage != null
      ? { mileage: row.mileage, at: row.performedAt }
      : null;
  }

  async listAll(): Promise<MaintenanceListItem[]> {
    const rows = await this.db.maintenance.findMany({
      orderBy: { performedAt: "desc" },
      include: {
        vehicle: { include: { model: { include: { brand: true } } } },
        rental: { select: { code: true } },
      },
    });
    return rows.map((r) => ({
      id: r.id,
      vehicleId: r.vehicleId,
      plate: r.vehicle.plate,
      vehicleLabel: `${r.vehicle.model.brand.name} ${r.vehicle.model.name}`,
      rentalId: r.rentalId,
      rentalCode: r.rental?.code ?? null,
      type: r.type as MaintenanceType,
      services: r.services,
      serviceDetails:
        (r.serviceDetails as Record<string, string> | null) ?? null,
      cost: r.cost ? r.cost.toNumber() : null,
      mileage: r.mileage,
      provider: r.provider,
      performedAt: r.performedAt,
      performedByCustomerId: r.performedByCustomerId,
      paidBy: r.paidBy as MaintenancePaidBy,
    }));
  }

  async distinctProviders(): Promise<string[]> {
    const rows = await this.db.maintenance.findMany({
      where: { provider: { not: null } },
      distinct: ["provider"],
      orderBy: { provider: "asc" },
      select: { provider: true },
    });
    return rows
      .map((r) => r.provider?.trim())
      .filter((p): p is string => Boolean(p));
  }

  async delete(id: string): Promise<void> {
    await this.db.maintenance.delete({ where: { id } });
  }
}
