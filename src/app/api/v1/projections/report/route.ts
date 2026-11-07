import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * GET /api/v1/projections/report?sim= → application/pdf: the technical report
 * for the accountant/investor, the same one `/api/projections/report` serves to
 * the Next screen (same `?sim=` scenario, same numbers). Inline, so it opens to
 * be reviewed before being forwarded.
 */
export const GET = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  const sim = new URL(req.url).searchParams.get("sim") || undefined;
  const { fileName, pdf } = await container.projectionReports.generatePdf({
    sim,
    generatedBy: staff.name,
  });
  return new Response(new Uint8Array(pdf), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${fileName}"`,
    },
  });
});
