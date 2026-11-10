import type { Prisma, PrismaClient } from "@prisma/client";
import type {
  LinkWithSupplier,
  LinkWithVehicle,
  Supplier,
  SupplierBilling,
  SupplierScope,
} from "@/core/suppliers/supplier.entity";
import type {
  MonthlyCost,
  SupplierData,
  SupplierRepository,
} from "@/core/suppliers/supplier.repository";
import type { Currency, ExpensePaymentMethod } from "@/core/shared/currency";
import { currentMonthKey, monthStart } from "@/core/shared/month";

type SupplierRow = Prisma.SupplierGetPayload<Record<string, never>>;

// A cost whose "vale até" is behind us no longer weighs on the projection.
function stillValid(): Prisma.SupplierWhereInput {
  return {
    OR: [{ endsOn: null }, { endsOn: { gte: monthStart(currentMonthKey()) } }],
  };
}

const paidWith = { currency: true, paymentMethod: true, paymentCardId: true } as const;

function toMonthlyCost(
  amount: number,
  s: { currency: string; paymentMethod: string | null; paymentCardId: string | null },
): MonthlyCost {
  return {
    amount,
    currency: s.currency as Currency,
    paymentMethod: s.paymentMethod as ExpensePaymentMethod | null,
    paymentCardId: s.paymentCardId,
  };
}

function toSupplier(r: SupplierRow): Supplier {
  return {
    id: r.id,
    name: r.name,
    scope: r.scope as SupplierScope,
    monthlyAmount: r.monthlyAmount.toNumber(),
    active: r.active,
    billing: r.billing as SupplierBilling,
    dueDay: r.dueDay,
    startsOn: r.startsOn,
    endsOn: r.endsOn,
    currency: r.currency as Currency,
    paymentMethod: r.paymentMethod as ExpensePaymentMethod | null,
    paymentCardId: r.paymentCardId,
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

  listLinksBySupplier(supplierId: string): Promise<LinkWithVehicle[]> {
    return this.linksWithVehicle({ supplierId });
  }

  listAllLinks(): Promise<LinkWithVehicle[]> {
    return this.linksWithVehicle({});
  }

  private async linksWithVehicle(
    where: Prisma.VehicleSupplierWhereInput,
  ): Promise<LinkWithVehicle[]> {
    const rows = await this.db.vehicleSupplier.findMany({
      where,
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
      currency: r.supplier.currency as Currency,
      paymentMethod: r.supplier.paymentMethod as ExpensePaymentMethod | null,
      paymentCardId: r.supplier.paymentCardId,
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

  async companyMonthlyCosts(): Promise<MonthlyCost[]> {
    const rows = await this.db.supplier.findMany({
      where: { scope: "COMPANY", active: true, ...stillValid() },
      select: { monthlyAmount: true, ...paidWith },
    });
    return rows.map((r) => toMonthlyCost(r.monthlyAmount.toNumber(), r));
  }

  async vehicleMonthlyCosts(): Promise<Map<string, MonthlyCost[]>> {
    const rows = await this.db.vehicleSupplier.findMany({
      where: { active: true, supplier: { active: true, ...stillValid() } },
      select: { vehicleId: true, monthlyAmount: true, supplier: { select: paidWith } },
    });
    const map = new Map<string, MonthlyCost[]>();
    for (const r of rows) {
      const list = map.get(r.vehicleId) ?? [];
      list.push(toMonthlyCost(r.monthlyAmount.toNumber(), r.supplier));
      map.set(r.vehicleId, list);
    }
    return map;
  }
}
