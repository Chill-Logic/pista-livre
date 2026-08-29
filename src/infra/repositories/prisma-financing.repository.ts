import type { Prisma, PrismaClient } from "@prisma/client";
import type { Financing } from "@/core/financings/financing.entity";
import type {
  CreateFinancingData,
  FinancingRepository,
  FinancingTerm,
  UpdateFinancingData,
} from "@/core/financings/financing.repository";

type Row = Prisma.FinancingGetPayload<Record<string, never>>;

function toEntity(r: Row): Financing {
  return {
    id: r.id,
    vehicleId: r.vehicleId,
    label: r.label,
    monthlyAmount: r.monthlyAmount.toNumber(),
    remainingInstallments: r.remainingInstallments,
    active: r.active,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

export class PrismaFinancingRepository implements FinancingRepository {
  constructor(private readonly db: PrismaClient) {}

  async create(data: CreateFinancingData): Promise<Financing> {
    const row = await this.db.financing.create({ data });
    return toEntity(row);
  }

  async update(id: string, data: UpdateFinancingData): Promise<Financing> {
    const row = await this.db.financing.update({ where: { id }, data });
    return toEntity(row);
  }

  async findById(id: string): Promise<Financing | null> {
    const row = await this.db.financing.findUnique({ where: { id } });
    return row ? toEntity(row) : null;
  }

  async listByVehicle(vehicleId: string): Promise<Financing[]> {
    const rows = await this.db.financing.findMany({
      where: { vehicleId },
      orderBy: { createdAt: "desc" },
    });
    return rows.map(toEntity);
  }

  async delete(id: string): Promise<void> {
    await this.db.financing.delete({ where: { id } });
  }

  async activeByVehicle(): Promise<Map<string, FinancingTerm[]>> {
    const rows = await this.db.financing.findMany({
      where: { active: true },
      select: {
        vehicleId: true,
        monthlyAmount: true,
        remainingInstallments: true,
      },
    });
    const map = new Map<string, FinancingTerm[]>();
    for (const r of rows) {
      const list = map.get(r.vehicleId) ?? [];
      list.push({
        monthlyAmount: r.monthlyAmount.toNumber(),
        remainingInstallments: r.remainingInstallments,
      });
      map.set(r.vehicleId, list);
    }
    return map;
  }
}
