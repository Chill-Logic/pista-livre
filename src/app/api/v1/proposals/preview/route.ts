import { container } from "@/infra/container";
import { readJsonBody } from "@/lib/read-json-body";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * POST /api/v1/proposals/preview {html} → application/pdf. The (edited) HTML as
 * PDF WITHOUT saving anything — the preview before issuing. Empty → 422.
 */
export const POST = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const pdf = await container.proposals.renderPreview(String(body.html ?? ""));
  return new Response(new Uint8Array(pdf), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'inline; filename="proposta-previa.pdf"',
    },
  });
});
