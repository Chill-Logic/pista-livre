import type { PrismaClient } from "@prisma/client";
import type { FileEncryptor } from "@/core/ports/file-encryptor.port";
import type { FileStorage } from "@/core/ports/storage.port";

/**
 * Pulls the text out of PDFs (no AI, no OCR: only PDFs that have a text
 * layer — a photo of a receipt stays out) so the search finds "óleo 20w50"
 * inside an invoice. Only kinds without customer PII: receipts, invoices and
 * proofs of maintenances, bills, charges and debts. CNH, proof of address,
 * contracts (CPF, address) and vehicle papers are NEVER extracted; and any
 * CPF-looking number that slips through is masked before saving.
 *
 * One row per document in `document_texts` (ok | empty | failed) = "already
 * tried": a broken PDF is not retried every tick.
 */
const ALLOWED_OWNERS = ["MAINTENANCE", "EXPENSE", "SUPPLIER", "PAYMENT", "DEBT", "DEBT_PAYMENT", "CUSTOMER_DEBT"] as const;
const MAX_CHARS = 20_000;
const MAX_BYTES = 15 * 1024 * 1024;
const PER_RUN = 10;

const CPF_LIKE = /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g;

export function cleanExtractedText(text: string): string {
  return text.replace(CPF_LIKE, "[cpf]").replace(/\s+/g, " ").trim().slice(0, MAX_CHARS);
}

export class DocumentTextExtractor {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly storage: FileStorage,
    private readonly encryptor: FileEncryptor,
  ) {}

  /** Extracts up to a few pending PDFs; returns how many got a row. */
  async run(): Promise<number> {
    // pdf.js needs Node 22 (Iterator helpers); production runs node:22. On an
    // older local Node, skip instead of marking every PDF as failed.
    if (typeof (globalThis as { Iterator?: unknown }).Iterator === "undefined") return 0;
    const pending = await this.prisma.document.findMany({
      where: {
        contentType: "application/pdf",
        ownerType: { in: [...ALLOWED_OWNERS] },
        searchText: null,
      },
      select: { id: true, storageKey: true, size: true },
      orderBy: { createdAt: "desc" },
      take: PER_RUN,
    });
    for (const doc of pending) {
      const result = await this.extract(doc.storageKey, doc.size);
      await this.prisma.documentText.upsert({
        where: { documentId: doc.id },
        create: { documentId: doc.id, ...result },
        update: { ...result, extractedAt: new Date() },
      });
    }
    return pending.length;
  }

  private async extract(key: string, size: number): Promise<{ text: string | null; status: string }> {
    if (size > MAX_BYTES) return { text: null, status: "skipped" };
    try {
      const raw = await this.storage.read(key);
      if (!raw) return { text: null, status: "failed" };
      const bytes = this.encryptor.decryptBytes(raw);
      const { extractText, getDocumentProxy } = await import("unpdf");
      const pdf = await getDocumentProxy(new Uint8Array(bytes));
      const { text } = await extractText(pdf, { mergePages: true });
      const clean = cleanExtractedText(Array.isArray(text) ? text.join(" ") : text);
      return clean ? { text: clean, status: "ok" } : { text: null, status: "empty" };
    } catch (error) {
      console.warn("[search] pdf text failed:", key, error instanceof Error ? error.message : error);
      return { text: null, status: "failed" };
    }
  }
}
