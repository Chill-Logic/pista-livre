import { NextResponse } from "next/server";
import {
  VEHICLE_DOCUMENT_TYPES,
  type VehicleDocumentType,
} from "@/core/ports/vehicle-document-reader.port";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { hitRateLimit } from "@/lib/rate-limit";

export const OPTIONS = preflight;

/** The API takes images up to 5 MB; the SPA shrinks the photo before sending. */
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_PDF_BYTES = 10 * 1024 * 1024;

/**
 * POST /api/v1/vehicles/read-document (multipart `file`: JPEG, PNG, WebP or
 * PDF of the CRLV) → {fields{plate, renavam, chassis, color, catalogItemId,
 * brand, model, year}, document{brandModel, manufactureYear, modelYear},
 * titleHolder ({kind: company} | {kind: partner, partnerId, name} | {kind:
 * unknown, name, document} | null), review[plate|renavam|chassis|model|year]}.
 * Saves nothing: it prefills the form. 20 reads per 10 min per person.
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
  if (!(VEHICLE_DOCUMENT_TYPES as readonly string[]).includes(file.type)) {
    throw new ValidationError("Envie uma foto (JPG, PNG ou WebP) ou o PDF do documento.", {
      file: "Formato não aceito",
    });
  }
  const isPdf = file.type === "application/pdf";
  if (file.size > (isPdf ? MAX_PDF_BYTES : MAX_IMAGE_BYTES)) {
    throw new ValidationError(`Arquivo grande demais (até ${isPdf ? 10 : 5} MB).`, { file: "Arquivo grande demais" });
  }
  const rl = hitRateLimit(`vehicle-document:${staff.id}`, { limit: 20, windowMs: 10 * 60_000 });
  if (!rl.allowed) {
    throw new ValidationError("Muitas leituras seguidas. Aguarde alguns minutos.");
  }

  const result = await container.vehicleDocuments.read(
    { data: Buffer.from(await file.arrayBuffer()), mediaType: file.type as VehicleDocumentType },
    { userId: staff.id, origin: { type: "VEHICLE_DOCUMENT", id: null } },
  );
  return NextResponse.json(result);
});
