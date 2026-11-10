import type { AiCallTrace } from "../ai-usage/ai-usage.entity";
import type { VehicleDocumentReading } from "../vehicles/vehicle-document";

export const VEHICLE_DOCUMENT_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
] as const;
export type VehicleDocumentType = (typeof VEHICLE_DOCUMENT_TYPES)[number];

export interface VehicleDocumentFile {
  data: Buffer;
  mediaType: VehicleDocumentType;
}

/** One catalogue item the model may match the document to. */
export interface VehicleDocumentCatalogChoice {
  id: string;
  /** "Yamaha Factor 150 2026". */
  label: string;
}

/**
 * Port: reads a vehicle registration (photo or PDF) into its printed fields.
 * Domain-agnostic; the adapter decides which model reads (see infra/ai).
 */
export interface VehicleDocumentReader {
  /** Whether the reading is available (AI integration saved, supported provider). */
  isEnabled(): Promise<boolean>;
  read(
    file: VehicleDocumentFile,
    catalog: VehicleDocumentCatalogChoice[],
    trace: AiCallTrace,
  ): Promise<VehicleDocumentReading>;
}
