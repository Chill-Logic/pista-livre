import { container } from "@/infra/container";
import { getStaff } from "@/lib/staff-auth";
import { toErrorResponse } from "@/lib/http";
import { UnauthorizedError } from "@/core/shared/errors";

/**
 * Extrato da diária em PDF, para o staff mandar ao locatário. Staff-only: o
 * middleware não cobre `/api/*`, a rota se defende sozinha. Abre inline (o
 * staff confere antes de encaminhar).
 */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const staff = await getStaff();
    if (!staff) throw new UnauthorizedError("Apenas usuários da gestão");

    const { id } = await params;
    const { fileName, pdf } = await container.rentStatements.generatePdf(id);

    return new Response(new Uint8Array(pdf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${fileName}"`,
      },
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}
