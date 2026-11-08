import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/** GET /api/v1/vehicles/:id/datasheet → application/pdf (ficha técnica; Bearer → blob). Staff-only. */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    await container.vehicles.getById(id); // 404
    const pdf = await container.documents.generateVehicleDatasheet(id);
    return new Response(new Uint8Array(pdf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="ficha-tecnica-${id}.pdf"`,
      },
    });
  },
);
