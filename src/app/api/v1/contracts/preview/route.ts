import { container } from "@/infra/container";
import { readJsonBody } from "@/lib/read-json-body";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * POST /api/v1/contracts/preview {rentalId, templateId, html} → application/pdf.
 * The edited body + the authoritative signature block, WITHOUT saving
 * anything. Empty → 422.
 */
export const POST = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const rentalId = String(body.rentalId ?? "");
  await container.rentals.getById(rentalId); // 404
  const pdf = await container.contracts.renderPreview({
    rentalId,
    templateId: String(body.templateId ?? ""),
    bodyHtml: String(body.html ?? ""),
  });
  return new Response(new Uint8Array(pdf), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'inline; filename="contrato-previa.pdf"',
    },
  });
});
