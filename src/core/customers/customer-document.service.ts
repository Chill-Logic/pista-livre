import type { AiCallTrace } from "../ai-usage/ai-usage.entity";
import type { CustomerDocumentFile, CustomerDocumentReader } from "../ports/customer-document-reader.port";
import { calendarPartsInBrasilia } from "../shared/date";
import { toCustomerPrefill, type CustomerDocumentPrefill } from "./customer-document";
import type { CustomerRepository } from "./customer.repository";

export interface CustomerDocumentResult extends CustomerDocumentPrefill {
  /** The CPF read is already a customer: open that one instead of duplicating. */
  existingCustomer: { id: string; name: string } | null;
}

/**
 * "Preencher pelo documento" in the customer form: the AI copies the printed
 * fields, the domain keeps only what checks out (CPF digits, real dates) and
 * says what to review. Saves nothing: the person checks and saves the form.
 */
export class CustomerDocumentService {
  constructor(
    private readonly reader: CustomerDocumentReader,
    private readonly customers: CustomerRepository,
  ) {}

  isEnabled(): Promise<boolean> {
    return this.reader.isEnabled();
  }

  async read(file: CustomerDocumentFile, trace: AiCallTrace): Promise<CustomerDocumentResult> {
    const reading = await this.reader.read(file, trace);
    const { year, month, day } = calendarPartsInBrasilia();
    const today = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const prefill = toCustomerPrefill(reading, today);
    const existing = prefill.fields.document ? await this.customers.findByDocument(prefill.fields.document) : null;
    return { ...prefill, existingCustomer: existing ? { id: existing.id, name: existing.name } : null };
  }
}
