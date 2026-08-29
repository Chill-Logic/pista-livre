import type { Prisma, PrismaClient } from "@prisma/client";
import type {
  LinkWithSupplier,
  LinkWithVehicle,
  Supplier,
  SupplierScope,
} from "@/core/suppliers/supplier.entity";
import type {
  SupplierData,
  SupplierRepository,
} from "@/core/suppliers/supplier.repository";

type SupplierRow = Prisma.SupplierGetPayload<Record<string, never>>;

function toSupplier(r: SupplierRow): Supplier {
  return {
    id: r.id,
    name: r.name,
    scope: r.scope as SupplierScope,
    monthlyAmount: r.monthlyAmount.toNumber(),
    active: r.active,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

export class PrismaSupplierRepository implements SupplierRepository {
  constructor(private readonly db: PrismaClient) {}

  async create(data: SupplierData): Promise<Supplier> {
    const row = await this.db.supplier.create({ data });
    return toSupplier(row);
  }

  async update(id: string, data: SupplierData): Promise<Supplier> {
    const row = await this.db.supplier.update({ where: { id }, data });
    return toSupplier(row);
  }

  async findById(id: string): Promise<Supplier | null> {
    const row = await this.db.supplier.findUnique({ where: { id } });
    return row ? toSupplier(row) : null;
  }

  async list(): Promise<Supplier[]> {
    const rows = await this.db.supplier.findMany({ orderBy: { name: "asc" } });
    return rows.map(toSupplier);
  }

  async delete(id: string): Promise<void> {
    await this.db.supplier.delete({ where: { id } });
  }

  async listLinksBySupplier(supplierId: string): Promise<LinkWithVehicle[]> {
    const rows = await this.db.vehicleSupplier.findMany({
      where: { supplierId },
      include: { vehicle: { include: { model: { include: { brand: true } } } } },
      orderBy: { vehicle: { plate: "asc" } },
    });
    return rows.map((r) => ({
      id: r.id,
      supplierId: r.supplierId,
      vehicleId: r.vehicleId,
      monthlyAmount: r.monthlyAmount.toNumber(),
      active: r.active,
      plate: r.vehicle.plate,
      vehicleLabel: `${r.vehicle.model.brand.name} ${r.vehicle.model.name}`,
    }));
  }

  async listLinksByVehicle(vehicleId: string): Promise<LinkWithSupplier[]> {
    const rows = await this.db.vehicleSupplier.findMany({
      where: { vehicleId },
      include: { supplier: true },
      orderBy: { supplier: { name: "asc" } },
    });
    return rows.map((r) => ({
      id: r.id,
      supplierId: r.supplierId,
      vehicleId: r.vehicleId,
      monthlyAmount: r.monthlyAmount.toNumber(),
      active: r.active,
      supplierName: r.supplier.name,
    }));
  }

  async upsertLink(
    supplierId: string,
    vehicleId: string,
    monthlyAmount: number,
  ): Promise<void> {
    await this.db.vehicleSupplier.upsert({
      where: { supplierId_vehicleId: { supplierId, vehicleId } },
      update: { monthlyAmount },
      create: { supplierId, vehicleId, monthlyAmount },
    });
  }

  async removeLink(supplierId: string, vehicleId: string): Promise<void> {
    await this.db.vehicleSupplier.deleteMany({
      where: { supplierId, vehicleId },
    });
  }

  async setAmountForVehicles(
    supplierId: string,
    vehicleIds: string[],
    monthlyAmount: number,
  ): Promise<void> {
    await this.db.vehicleSupplier.updateMany({
      where: { supplierId, vehicleId: { in: vehicleIds } },
      data: { monthlyAmount },
    });
  }

  async companyMonthlyTotal(): Promise<number> {
    const agg = await this.db.supplier.aggregate({
      where: { scope: "COMPANY", active: true },
      _sum: { monthlyAmount: true },
    });
    return agg._sum.monthlyAmount?.toNumber() ?? 0;
  }

  async vehicleMonthlyByVehicle(): Promise<Map<string, number>> {
    const rows = await this.db.vehicleSupplier.findMany({
      where: { active: true, supplier: { active: true } },
      select: { vehicleId: true, monthlyAmount: true },
    });
    const map = new Map<string, number>();
    for (const r of rows) {
      map.set(
        r.vehicleId,
        (map.get(r.vehicleId) ?? 0) + r.monthlyAmount.toNumber(),
      );
    }
    return map;
  }
}
