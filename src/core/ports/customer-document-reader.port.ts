import type { AiCallTrace } from "../ai-usage/ai-usage.entity";
import type { CustomerDocumentReading } from "../customers/customer-document";

export const CUSTOMER_DOCUMENT_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
export type CustomerDocumentType = (typeof CUSTOMER_DOCUMENT_TYPES)[number];

export interface CustomerDocumentFile {
  data: Buffer;
  mediaType: CustomerDocumentType;
}

/**
 * Port: reads a person's document (CNH, RG, proof of residence) into its
 * printed fields. The adapter decides which model reads (see infra/ai).
 */
export interface CustomerDocumentReader {
  isEnabled(): Promise<boolean>;
  read(file: CustomerDocumentFile, trace: AiCallTrace): Promise<CustomerDocumentReading>;
}
