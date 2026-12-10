import { randomUUID } from "node:crypto";
import { NotFoundError, ValidationError } from "../shared/errors";
import { slugify } from "../shared/slug";
import type { DocumentService } from "../documents/document.service";
import {
  createRequirementSchema,
  updateInspectionPolicySchema,
  type CreateRequirementInput,
  type UpdateInspectionPolicyInput,
} from "./inspection.dto";
import type {
  Inspection,
  InspectionActor,
  InspectionPolicy,
  InspectionRequirement,
  InspectionType,
} from "./inspection.entity";
import type {
  CreateCompleteInspectionData,
  InspectionListItem,
  InspectionPolicyRepository,
  InspectionRepository,
  InspectionRequirementRepository,
  NewInspectionItemData,
} from "./inspection.repository";

/** CRUD for the per-vehicle-type inspection requirements. */
export class InspectionRequirementService {
  constructor(private readonly repo: InspectionRequirementRepository) {}

  listByVehicleType(vehicleTypeId: string): Promise<InspectionRequirement[]> {
    return this.repo.listByVehicleType(vehicleTypeId);
  }

  async create(input: CreateRequirementInput): Promise<InspectionRequirement> {
    const data = createRequirementSchema.parse(input);
    return this.repo.create({
      vehicleTypeId: data.vehicleTypeId,
      kind: data.kind,
      key: slugify(data.label),
      label: data.label,
      required: data.required,
      position: data.position,
    });
  }

  async update(
    id: string,
    input: Omit<CreateRequirementInput, "vehicleTypeId">,
  ): Promise<InspectionRequirement> {
    const existing = await this.repo.findById(id);
    if (!existing) throw new NotFoundError("InspectionRequirement", id);
    return this.repo.update(id, {
      kind: input.kind ?? existing.kind,
      key: slugify(input.label),
      label: input.label,
      required: input.required ?? true,
      position: input.position ?? existing.position,
    });
  }

  async delete(id: string): Promise<void> {
    await this.repo.delete(id);
  }
}

/** Photo input for an inspection item. */
export interface InspectionPhotoInput {
  key: string;
  label: string;
  filename: string;
  contentType: string;
  body: Buffer;
}

export interface CreateInspectionInput {
  vehicleId: string;
  rentalId?: string | null;
  type: InspectionType;
  performedBy: InspectionActor;
  performedByUserId?: string | null;
  performedByCustomerId?: string | null;
  mileage: number | null;
  notes?: string | null;
  photos: InspectionPhotoInput[];
  checks?: { key: string; label: string; value: boolean }[];
}

export class InspectionService {
  constructor(
    private readonly repo: InspectionRepository,
    private readonly documents: DocumentService,
  ) {}

  listByVehicle(vehicleId: string): Promise<Inspection[]> {
    return this.repo.listByVehicle(vehicleId);
  }

  listByRental(rentalId: string): Promise<Inspection[]> {
    return this.repo.listByRental(rentalId);
  }

  listAll(): Promise<InspectionListItem[]> {
    return this.repo.listAll();
  }

  latestMileage(vehicleId: string): Promise<number | null> {
    return this.repo.latestMileage(vehicleId);
  }

  latestMileageReading(
    vehicleId: string,
  ): Promise<{ mileage: number; at: Date } | null> {
    return this.repo.latestMileageReading(vehicleId);
  }

  async getById(id: string): Promise<Inspection> {
    const inspection = await this.repo.findById(id);
    if (!inspection) throw new NotFoundError("Inspection", id);
    return inspection;
  }

  byIds(ids: string[]): Promise<Inspection[]> {
    return this.repo.findByIds(ids);
  }

  async create(input: CreateInspectionInput): Promise<Inspection> {
    if (!input.vehicleId) throw new ValidationError("Veículo é obrigatório");
    if (input.mileage != null && input.mileage < 0) {
      throw new ValidationError("Quilometragem inválida");
    }

    // The id is chosen up front so the photos can be uploaded under it
    // BEFORE anything touches the database: storage can't join a database
    // transaction, so the order is upload everything → write everything in
    // one transaction → on failure, delete what was uploaded (compensation).
    const inspectionId = randomUUID();
    const uploadedKeys: string[] = [];
    const photos: CreateCompleteInspectionData["photos"] = [];
    let position = 0;

    try {
      for (const photo of input.photos) {
        const document = await this.documents.storeFile({
          ownerType: "INSPECTION",
          ownerId: inspectionId,
          categoryId: null,
          filename: photo.filename,
          contentType: photo.contentType,
          body: photo.body,
        });
        uploadedKeys.push(document.storageKey);
        photos.push({
          document,
          item: {
            kind: "PHOTO",
            key: photo.key,
            label: photo.label,
            numericValue: null,
            textValue: null,
            boolValue: null,
            position: position++,
          },
        });
      }

      const checks: NewInspectionItemData[] = (input.checks ?? []).map(
        (check) => ({
          kind: "CHECK",
          key: check.key,
          label: check.label,
          numericValue: null,
          textValue: null,
          boolValue: check.value,
          position: position++,
        }),
      );

      await this.repo.createComplete({
        inspection: {
          id: inspectionId,
          vehicleId: input.vehicleId,
          rentalId: input.rentalId ?? null,
          type: input.type,
          performedBy: input.performedBy,
          performedByUserId: input.performedByUserId ?? null,
          performedByCustomerId: input.performedByCustomerId ?? null,
          mileage: input.mileage,
          notes: input.notes ?? null,
        },
        photos,
        checks,
      });
    } catch (error) {
      // An upload failed (nothing in the database yet) or the transaction
      // rolled back: either way, no file may stay behind without its row.
      await this.documents.discardStoredFiles(uploadedKeys);
      throw error;
    }

    return this.getById(inspectionId);
  }

  async delete(id: string): Promise<void> {
    const inspection = await this.getById(id);
    // Remove photo files (best-effort), then the inspection (items cascade).
    for (const item of inspection.items) {
      if (item.documentId) {
        try {
          await this.documents.delete(item.documentId);
        } catch {
          // already gone
        }
      }
    }
    await this.repo.delete(id);
  }
}

export class InspectionPolicyService {
  constructor(private readonly repo: InspectionPolicyRepository) {}

  get(): Promise<InspectionPolicy> {
    return this.repo.get();
  }

  async update(input: UpdateInspectionPolicyInput): Promise<InspectionPolicy> {
    const data = updateInspectionPolicySchema.parse(input);
    return this.repo.update(data);
  }
}
