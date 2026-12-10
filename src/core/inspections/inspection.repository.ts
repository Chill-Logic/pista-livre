import type { CreateDocumentData } from "../documents/document.repository";
import type {
  Inspection,
  InspectionActor,
  InspectionItemKind,
  InspectionPolicy,
  InspectionRequirement,
  InspectionType,
} from "./inspection.entity";

export interface CreateRequirementData {
  vehicleTypeId: string;
  kind: InspectionItemKind;
  key: string;
  label: string;
  required: boolean;
  position: number;
}

export type UpdateRequirementData = Omit<CreateRequirementData, "vehicleTypeId">;

export interface InspectionRequirementRepository {
  listByVehicleType(vehicleTypeId: string): Promise<InspectionRequirement[]>;
  findById(id: string): Promise<InspectionRequirement | null>;
  create(data: CreateRequirementData): Promise<InspectionRequirement>;
  update(id: string, data: UpdateRequirementData): Promise<InspectionRequirement>;
  delete(id: string): Promise<void>;
}

export interface CreateInspectionData {
  vehicleId: string;
  rentalId: string | null;
  type: InspectionType;
  performedBy: InspectionActor;
  performedByUserId: string | null;
  performedByCustomerId: string | null;
  mileage: number | null;
  notes: string | null;
}

export interface CreateInspectionItemData {
  inspectionId: string;
  kind: InspectionItemKind;
  key: string;
  label: string;
  numericValue: number | null;
  textValue: string | null;
  boolValue: boolean | null;
  documentId: string | null;
  position: number;
}

/** Read model for the global inspections list (vehicle, attachments, who). */
export interface InspectionListItem {
  id: string;
  vehicleId: string;
  plate: string;
  vehicleLabel: string; // "Toyota Corolla"
  type: InspectionType;
  performedBy: InspectionActor;
  performedByUserId: string | null;
  performedByCustomerId: string | null;
  rentalId: string | null;
  rentalCode: string | null;
  attachments: number; // number of photo items
  mileage: number | null;
  createdAt: Date;
}

/** An item as the service builds it, before the inspection/document ids exist. */
export type NewInspectionItemData = Omit<
  CreateInspectionItemData,
  "inspectionId" | "documentId"
>;

/**
 * Everything a new inspection writes to the database, in one go: the
 * inspection itself (with an id chosen up front, so the photos could be
 * uploaded under it), each photo's Document row + its item, and the checks.
 */
export interface CreateCompleteInspectionData {
  inspection: CreateInspectionData & { id: string };
  photos: { document: CreateDocumentData; item: NewInspectionItemData }[];
  checks: NewInspectionItemData[];
}

export interface InspectionRepository {
  /**
   * Writes the inspection, its photo documents and all items in ONE database
   * transaction — either everything lands or nothing does (no inspection
   * without its photos, no document rows pointing at a missing inspection).
   * Returns the inspection id.
   */
  createComplete(data: CreateCompleteInspectionData): Promise<string>;
  findById(id: string): Promise<Inspection | null>;
  findByIds(ids: string[]): Promise<Inspection[]>;
  listByVehicle(vehicleId: string): Promise<Inspection[]>;
  /** Inspections tied to a rental, newest first. */
  listByRental(rentalId: string): Promise<Inspection[]>;
  /** All inspections, newest first, enriched with vehicle + attachment count. */
  listAll(): Promise<InspectionListItem[]>;
  /** Latest odometer reading for a vehicle (from inspections). */
  latestMileage(vehicleId: string): Promise<number | null>;
  /** Latest odometer reading with its effective date (for cross-source km). */
  latestMileageReading(
    vehicleId: string,
  ): Promise<{ mileage: number; at: Date } | null>;
  delete(id: string): Promise<void>;
}

export interface InspectionPolicyRepository {
  get(): Promise<InspectionPolicy>;
  update(data: InspectionPolicy): Promise<InspectionPolicy>;
}
