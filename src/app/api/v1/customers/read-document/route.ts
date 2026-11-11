import { NextResponse } from "next/server";
import {
  CUSTOMER_DOCUMENT_TYPES,
  type CustomerDocumentType,
} from "@/core/ports/customer-document-reader.port";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { hitRateLimit } from "@/lib/rate-limit";

export const OPTIONS = preflight;

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_PDF_BYTES = 10 * 1024 * 1024;

/**
 * POST /api/v1/customers/read-document (multipart `file`: JPEG, PNG, WebP or
 * PDF of a CNH, RG or proof of residence) → {kind (cnh|rg|comprovante|outro),
 * fields{name?, document?, rg?, birthDate? (AAAA-MM-DD), zip?, addressLine?,
 * addressNumber?, complement?, neighborhood?, city?, state?}, license{number,
 * issuedAt, validUntil}|null, review[] (texts to check), existingCustomer{id,
 * name}|null}. Only fields that check out come back (a CPF with wrong digits
 * doesn't). Saves nothing: it prefills the form. 20 reads per 10 min per person.
 */
export const POST = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  const form = await req.formData().catch(() => {
    throw new ValidationError("Envie multipart/form-data");
  });
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) {
    throw new ValidationError("Envie a foto ou o PDF do documento.", { file: "Arquivo obrigatório" });
  }
  if (!(CUSTOMER_DOCUMENT_TYPES as readonly string[]).includes(file.type)) {
    throw new ValidationError("Envie uma foto (JPG, PNG ou WebP) ou o PDF do documento.", { file: "Formato não aceito" });
  }
  const isPdf = file.type === "application/pdf";
  if (file.size > (isPdf ? MAX_PDF_BYTES : MAX_IMAGE_BYTES)) {
    throw new ValidationError(`Arquivo grande demais (até ${isPdf ? 10 : 5} MB).`, { file: "Arquivo grande demais" });
  }
  if (!hitRateLimit(`customer-document:${staff.id}`, { limit: 20, windowMs: 10 * 60_000 }).allowed) {
    throw new ValidationError("Muitas leituras seguidas. Aguarde alguns minutos.");
  }
  const result = await container.customerDocuments.read(
    { data: Buffer.from(await file.arrayBuffer()), mediaType: file.type as CustomerDocumentType },
    { userId: staff.id, origin: { type: "CUSTOMER_DOCUMENT", id: null } },
  );
  return NextResponse.json(result);
});

/** GET /api/v1/customers/read-document → {enabled}: the form shows "Preencher pelo documento" only when true. */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  return NextResponse.json({ enabled: await container.customerDocuments.isEnabled() });
});
