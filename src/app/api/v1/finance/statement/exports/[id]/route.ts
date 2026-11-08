import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const safeName = (name: string) => name.replace(/["\r\n\\]/g, "").slice(0, 200);

/** GET /api/v1/finance/statement/exports/:id → the .xlsx exactly as it was exported (Bearer → blob). */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const { record, bytes } = await container.statements.readExport(id);
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": XLSX,
        "Content-Disposition": `attachment; filename="${safeName(record.fileName)}"`,
      },
    });
  },
);

/** DELETE /api/v1/finance/statement/exports/:id → 204 (record + file). */
export const DELETE = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    await container.statements.deleteExport(id);
    return new Response(null, { status: 204 });
  },
);
