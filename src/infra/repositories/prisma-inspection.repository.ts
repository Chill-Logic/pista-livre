import { Prisma, type PrismaClient } from "@prisma/client";
import { ConflictError } from "@/core/shared/errors";
import type {
  Inspection,
  InspectionActor,
  InspectionItem,
  InspectionItemKind,
  InspectionPolicy,
  InspectionRequirement,
  InspectionType,
} from "@/core/inspections/inspection.entity";
import type {
  CreateCompleteInspectionData,
  CreateRequirementData,
  InspectionListItem,
  InspectionPolicyRepository,
  InspectionRepository,
  InspectionRequirementRepository,
  UpdateRequirementData,
} from "@/core/inspections/inspection.repository";

type ReqRow = Prisma.InspectionRequirementGetPayload<Record<string, never>>;
function toRequirement(r: ReqRow): InspectionRequirement {
  return {
    id: r.id,
    vehicleTypeId: r.vehicleTypeId,
    kind: r.kind as InspectionItemKind,
    key: r.key,
    label: r.label,
    required: r.required,
    position: r.position,
  };
}

export class PrismaInspectionRequirementRepository
  implements InspectionRequirementRepository
{
  constructor(private readonly db: PrismaClient) {}

  async listByVehicleType(
    vehicleTypeId: string,
  ): Promise<InspectionRequirement[]> {
    const rows = await this.db.inspectionRequirement.findMany({
      where: { vehicleTypeId },
      orderBy: { position: "asc" },
    });
    return rows.map(toRequirement);
  }

  async findById(id: string): Promise<InspectionRequirement | null> {
    const row = await this.db.inspectionRequirement.findUnique({
      where: { id },
    });
    return row ? toRequirement(row) : null;
  }

  async create(data: CreateRequirementData): Promise<InspectionRequirement> {
    try {
      const row = await this.db.inspectionRequirement.create({ data });
      return toRequirement(row);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new ConflictError("Já existe um item de vistoria com esse rótulo");
      }
      throw error;
    }
  }

  async update(
    id: string,
    data: UpdateRequirementData,
  ): Promise<InspectionRequirement> {
    const row = await this.db.inspectionRequirement.update({
      where: { id },
      data,
    });
    return toRequirement(row);
  }

  async delete(id: string): Promise<void> {
    await this.db.inspectionRequirement.delete({ where: { id } });
  }
}

const inspectionInclude = {
  items: { orderBy: { position: "asc" } },
} satisfies Prisma.InspectionInclude;
type InspectionRow = Prisma.InspectionGetPayload<{
  include: typeof inspectionInclude;
}>;

function toItem(i: InspectionRow["items"][number]): InspectionItem {
  return {
    id: i.id,
    inspectionId: i.inspectionId,
    kind: i.kind as InspectionItemKind,
    key: i.key,
    label: i.label,
    numericValue: i.numericValue,
    textValue: i.textValue,
    boolValue: i.boolValue,
    documentId: i.documentId,
    position: i.position,
  };
}

function toInspection(row: InspectionRow): Inspection {
  return {
    id: row.id,
    vehicleId: row.vehicleId,
    rentalId: row.rentalId,
    type: row.type as InspectionType,
    performedBy: row.performedBy as InspectionActor,
    performedByUserId: row.performedByUserId,
    performedByCustomerId: row.performedByCustomerId,
    mileage: row.mileage,
    notes: row.notes,
    createdAt: row.createdAt,
    items: row.items.map(toItem),
  };
}

export class PrismaInspectionRepository implements InspectionRepository {
  constructor(private readonly db: PrismaClient) {}

  async createComplete(data: CreateCompleteInspectionData): Promise<string> {
    return this.db.$transaction(async (tx) => {
      const inspection = await tx.inspection.create({ data: data.inspection });
      const items: Prisma.InspectionItemCreateManyInput[] = [];
      for (const photo of data.photos) {
        const doc = await tx.document.create({
          data: {
            ownerType: photo.document.ownerType,
            ownerId: photo.document.ownerId,
            categoryId: photo.document.categoryId ?? null,
            filename: photo.document.filename,
            contentType: photo.document.contentType,
            size: photo.document.size,
            storageKey: photo.document.storageKey,
            url: photo.document.url,
            provider: photo.document.provider ?? null,
            externalId: photo.document.externalId ?? null,
            uploadedByCustomerId: photo.document.uploadedByCustomerId ?? null,
          },
          select: { id: true },
        });
        items.push({
          ...photo.item,
          inspectionId: inspection.id,
          documentId: doc.id,
        });
      }
      for (const check of data.checks) {
        items.push({ ...check, inspectionId: inspection.id, documentId: null });
      }
      if (items.length) await tx.inspectionItem.createMany({ data: items });
      return inspection.id;
    });
  }

  async findById(id: string): Promise<Inspection | null> {
    const row = await this.db.inspection.findUnique({
      where: { id },
      include: inspectionInclude,
    });
    return row ? toInspection(row) : null;
  }

  async findByIds(ids: string[]): Promise<Inspection[]> {
    if (ids.length === 0) return [];
    const rows = await this.db.inspection.findMany({
      where: { id: { in: ids } },
      include: inspectionInclude,
    });
    return rows.map(toInspection);
  }

  async listByVehicle(vehicleId: string): Promise<Inspection[]> {
    const rows = await this.db.inspection.findMany({
      where: { vehicleId },
      include: inspectionInclude,
      orderBy: { createdAt: "asc" }, // oldest → newest
    });
    return rows.map(toInspection);
  }

  async listByRental(rentalId: string): Promise<Inspection[]> {
    const rows = await this.db.inspection.findMany({
      where: { rentalId },
      include: inspectionInclude,
      orderBy: { createdAt: "desc" }, // newest first
    });
    return rows.map(toInspection);
  }

  async listAll(): Promise<InspectionListItem[]> {
    const rows = await this.db.inspection.findMany({
      orderBy: { createdAt: "desc" }, // newest first
      include: {
        vehicle: { include: { model: { include: { brand: true } } } },
        rental: { select: { code: true } },
        items: { select: { kind: true } },
      },
    });
    return rows.map((r) => ({
      id: r.id,
      vehicleId: r.vehicleId,
      plate: r.vehicle.plate,
      vehicleLabel: `${r.vehicle.model.brand.name} ${r.vehicle.model.name}`,
      type: r.type as InspectionType,
      performedBy: r.performedBy as InspectionActor,
      performedByUserId: r.performedByUserId,
      performedByCustomerId: r.performedByCustomerId,
      rentalId: r.rentalId,
      rentalCode: r.rental?.code ?? null,
      attachments: r.items.filter((i) => i.kind === "PHOTO").length,
      mileage: r.mileage,
      createdAt: r.createdAt,
    }));
  }

  async latestMileage(vehicleId: string): Promise<number | null> {
    const reading = await this.latestMileageReading(vehicleId);
    return reading?.mileage ?? null;
  }

  async latestMileageReading(
    vehicleId: string,
  ): Promise<{ mileage: number; at: Date } | null> {
    const row = await this.db.inspection.findFirst({
      where: { vehicleId, mileage: { not: null } },
      orderBy: { createdAt: "desc" },
      select: { mileage: true, createdAt: true },
    });
    // The vistoria's createdAt is its effective reading date.
    return row?.mileage != null
      ? { mileage: row.mileage, at: row.createdAt }
      : null;
  }

  async delete(id: string): Promise<void> {
    await this.db.inspection.delete({ where: { id } });
  }
}

const DEFAULT_POLICY: InspectionPolicy = {
  fullEveryDays: 15,
  kmEveryDays: 7,
  kmEveryKm: 1000,
  kmOnMaintenance: true,
};

export class PrismaInspectionPolicyRepository
  implements InspectionPolicyRepository
{
  constructor(private readonly db: PrismaClient) {}

  async get(): Promise<InspectionPolicy> {
    const row = await this.db.inspectionPolicy.findFirst();
    if (!row) {
      const created = await this.db.inspectionPolicy.create({
        data: DEFAULT_POLICY,
      });
      return this.toEntity(created);
    }
    return this.toEntity(row);
  }

  async update(data: InspectionPolicy): Promise<InspectionPolicy> {
    const existing = await this.db.inspectionPolicy.findFirst();
    if (!existing) {
      const created = await this.db.inspectionPolicy.create({ data });
      return this.toEntity(created);
    }
    const row = await this.db.inspectionPolicy.update({
      where: { id: existing.id },
      data,
    });
    return this.toEntity(row);
  }

  private toEntity(
    row: Prisma.InspectionPolicyGetPayload<Record<string, never>>,
  ): InspectionPolicy {
    return {
      fullEveryDays: row.fullEveryDays,
      kmEveryDays: row.kmEveryDays,
      kmEveryKm: row.kmEveryKm,
      kmOnMaintenance: row.kmOnMaintenance,
    };
  }
}
