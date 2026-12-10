import { container } from "@/infra/container";
import { readJsonBody } from "@/lib/read-json-body";
import { apiRoute, preflight } from "@/lib/api-v1";
import { requirePartnerStaff } from "../../../../../../partners/partner-admin";
import { instrumentOf } from "../../../instrument-dto";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ id: string; instrumentId: string }> };

/** POST /api/v1/partner-contracts/:id/instruments/:instrumentId/document/preview {html} → the PDF (nothing saved). */
export const POST = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerStaff(req);
  const { id, instrumentId } = await params;
  await instrumentOf(id, instrumentId);
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const pdf = await container.partnerDocuments.previewInstrument(instrumentId, String(body.html ?? ""));
  return new Response(new Uint8Array(pdf), {
    status: 200,
    headers: { "Content-Type": "application/pdf", "Content-Disposition": 'inline; filename="termo-previa.pdf"' },
  });
});
