import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { optIsoDate } from "@/app/api/v1/charges/charge-write";

export const OPTIONS = preflight;

const iso = (d: Date) => d.toISOString().slice(0, 10);

/**
 * GET /api/v1/finance/statement/bank-pdf?start=&end= → application/pdf: the
 * OFFICIAL Inter statement (the document the accountant reconciles by account).
 * Default: last 30 days. Inter not configured/down → 502/422 with its message.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const q = new URL(req.url).searchParams;
  const today = new Date();
  const start = optIsoDate(q.get("start"), "start") ?? iso(new Date(today.getTime() - 30 * 86_400_000));
  const end = optIsoDate(q.get("end"), "end") ?? iso(today);
  const pdf = await container.bankReader.exportStatementPdf({ start, end });
  return new Response(new Uint8Array(pdf), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="extrato-inter-${start}_a_${end}.pdf"`,
    },
  });
});
