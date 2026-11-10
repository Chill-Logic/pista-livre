import { Prisma, type PrismaClient } from "@prisma/client";
import { ConflictError } from "@/core/shared/errors";
import { paginate, type Page } from "@/core/shared/pagination";
import type { Vehicle, VehicleStatus } from "@/core/vehicles/vehicle.entity";
import type {
  CreateVehicleData,
  ListVehiclesFilter,
  VehicleRepository,
} from "@/core/vehicles/vehicle.repository";

// Maps a unique-constraint target to a friendly Portuguese field name.
const UNIQUE_FIELD_LABELS: Record<string, string> = {
  plate: "placa",
  chassis: "chassi",
  renavam: "renavam",
};

// Vehicles are always loaded with their model/brand and category/type, so the
// domain entity can expose all derived refs.
const vehicleInclude = {
  model: { include: { brand: true } },
  category: { include: { vehicleType: true } },
  titleHolderPartner: { select: { id: true, name: true } },
  ownerPartner: { select: { id: true, name: true } },
} satisfies Prisma.VehicleInclude;

type VehicleRow = Prisma.VehicleGetPayload<{ include: typeof vehicleInclude }>;

function toEntity(row: VehicleRow): Vehicle {
  return {
    id: row.id,
    plate: row.plate,
    type: {
      id: row.category.vehicleType.id,
      name: row.category.vehicleType.name,
      slug: row.category.vehicleType.slug,
    },
    brand: { id: row.model.brand.id, name: row.model.brand.name },
    model: { id: row.model.id, name: row.model.name },
    year: row.year,
    category: { id: row.category.id, name: row.category.name, slug: row.category.slug },
    color: row.color,
    chassis: row.chassis,
    renavam: row.renavam,
    mileage: row.mileage,
    status: row.status as VehicleStatus,
    titleHolder: row.titleHolderPartner ? { partnerId: row.titleHolderPartner.id, name: row.titleHolderPartner.name } : null,
    owner: row.ownerPartner ? { partnerId: row.ownerPartner.id, name: row.ownerPartner.name } : null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function uniqueConflict(target: unknown): ConflictError {
  const field = Array.isArray(target) ? String(target[0]) : String(target);
  const label = UNIQUE_FIELD_LABELS[field] ?? field;
  const message = `Já existe um veículo com esse(a) ${label}`;
  return new ConflictError(message, { [field]: message });
}

export class PrismaVehicleRepository implements VehicleRepository {
  constructor(private readonly db: PrismaClient) {}

  async create(data: CreateVehicleData): Promise<Vehicle> {
    try {
      const row = await this.db.vehicle.create({
        // `rate` is a dead column (NOT NULL, no default): the price lives on
        // the rentals, and the projections take it from there.
        data: { ...data, rate: 0 },
        include: vehicleInclude,
      });
      return toEntity(row);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw uniqueConflict(error.meta?.target);
      }
      throw error;
    }
  }

  async findById(id: string): Promise<Vehicle | null> {
    const row = await this.db.vehicle.findUnique({
      where: { id },
      include: vehicleInclude,
    });
    return row ? toEntity(row) : null;
  }

  async findByIds(ids: string[]): Promise<Vehicle[]> {
    if (ids.length === 0) return [];
    const rows = await this.db.vehicle.findMany({
      where: { id: { in: ids } },
      include: vehicleInclude,
    });
    return rows.map(toEntity);
  }

  async findByPlate(plate: string): Promise<Vehicle | null> {
    const row = await this.db.vehicle.findUnique({
      where: { plate },
      include: vehicleInclude,
    });
    return row ? toEntity(row) : null;
  }

  async listAll(): Promise<Vehicle[]> {
    const rows = await this.db.vehicle.findMany({
      include: vehicleInclude,
      orderBy: { createdAt: "asc" },
    });
    return rows.map(toEntity);
  }

  async list(filter: ListVehiclesFilter): Promise<Page<Vehicle>> {
    const where: Prisma.VehicleWhereInput = {
      status: filter.status,
      ...(filter.owner ? { ownerPartnerId: filter.owner === "company" ? null : filter.owner } : {}),
      ...(filter.rented === undefined
        ? {}
        : filter.rented
          ? { rentals: { some: { status: "ACTIVE" } } }
          : { rentals: { none: { status: "ACTIVE" } } }),
      ...(filter.typeSlug
        ? { category: { vehicleType: { slug: filter.typeSlug } } }
        : {}),
      ...(filter.search
        ? {
            OR: [
              { plate: { contains: filter.search, mode: "insensitive" } },
              { chassis: { contains: filter.search, mode: "insensitive" } },
              { renavam: { contains: filter.search, mode: "insensitive" } },
              {
                model: {
                  name: { contains: filter.search, mode: "insensitive" },
                },
              },
              {
                model: {
                  brand: {
                    name: { contains: filter.search, mode: "insensitive" },
                  },
                },
              },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.db.vehicle.findMany({
        where,
        include: vehicleInclude,
        orderBy: { createdAt: "desc" },
        skip: (filter.page - 1) * filter.pageSize,
        take: filter.pageSize,
      }),
      this.db.vehicle.count({ where }),
    ]);

    return paginate(rows.map(toEntity), total, filter);
  }

  async update(id: string, data: CreateVehicleData): Promise<Vehicle> {
    try {
      const row = await this.db.vehicle.update({
        where: { id },
        data,
        include: vehicleInclude,
      });
      return toEntity(row);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw uniqueConflict(error.meta?.target);
      }
      throw error;
    }
  }

  async updateStatus(id: string, status: VehicleStatus): Promise<Vehicle> {
    const row = await this.db.vehicle.update({
      where: { id },
      data: { status },
      include: vehicleInclude,
    });
    return toEntity(row);
  }

  async delete(id: string): Promise<void> {
    try {
      await this.db.vehicle.delete({ where: { id } });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2003"
      ) {
        throw new ConflictError(
          "Não é possível excluir: o veículo possui locações vinculadas",
        );
      }
      throw error;
    }
  }

  async distinctYears(): Promise<number[]> {
    const rows = await this.db.vehicle.findMany({
      distinct: ["year"],
      select: { year: true },
      orderBy: { year: "desc" },
    });
    return rows.map((r) => r.year);
  }
}
