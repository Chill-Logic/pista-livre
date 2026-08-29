export const INSPECTION_TYPES = ["FULL", "KM"] as const;
export type InspectionType = (typeof INSPECTION_TYPES)[number];

export const INSPECTION_ACTORS = ["LESSOR", "LESSEE"] as const;
export type InspectionActor = (typeof INSPECTION_ACTORS)[number];

export const INSPECTION_ITEM_KINDS = ["PHOTO", "READING", "CHECK"] as const;
export type InspectionItemKind = (typeof INSPECTION_ITEM_KINDS)[number];

/** What an inspection requires for a given vehicle type (configurable). */
export interface InspectionRequirement {
  id: string;
  vehicleTypeId: string;
  kind: InspectionItemKind;
  key: string;
  label: string;
  required: boolean;
  position: number;
}

/** One captured item of an inspection. Photos carry a documentId. */
export interface InspectionItem {
  id: string;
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

/** A performed inspection. Belongs to a vehicle; km lives in `mileage`. */
export interface Inspection {
  id: string;
  vehicleId: string;
  rentalId: string | null;
  type: InspectionType;
  performedBy: InspectionActor;
  performedByUserId: string | null;
  performedByCustomerId: string | null;
  mileage: number | null;
  notes: string | null;
  createdAt: Date;
  items: InspectionItem[];
}

/** Global inspection cadence policy. */
export interface InspectionPolicy {
  fullEveryDays: number;
  kmEveryDays: number;
  kmEveryKm: number;
  kmOnMaintenance: boolean;
}
