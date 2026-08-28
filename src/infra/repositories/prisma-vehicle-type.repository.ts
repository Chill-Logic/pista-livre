import type { PrismaClient, VehicleType as VehicleTypeRow } from "@prisma/client";
import type { VehicleType } from "@/core/vehicle-types/vehicle-type.entity";
import type { VehicleTypeRepository } from "@/core/vehicle-types/vehicle-type.repository";

function toEntity(row: VehicleTypeRow): VehicleType {
  return { id: row.id, name: row.name, slug: row.slug };
}

export class PrismaVehicleTypeRepository implements VehicleTypeRepository {
  constructor(private readonly db: PrismaClient) {}

  async listAll(): Promise<VehicleType[]> {
    const rows = await this.db.vehicleType.findMany({ orderBy: { name: "asc" } });
    return rows.map(toEntity);
  }
}
