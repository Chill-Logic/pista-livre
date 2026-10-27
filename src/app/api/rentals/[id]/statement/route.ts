import { container } from "@/infra/container";
import { getStaff } from "@/lib/staff-auth";
import { toErrorResponse } from "@/lib/http";
import { UnauthorizedError } from "@/core/shared/errors";
import { customerDebtOriginLabel } from "@/lib/labels";

/**
 * Extrato da diária em PDF, para o staff mandar ao locatário. Staff-only: o
 * middleware não cobre `/api/*`, a rota se defende sozinha. Abre inline (o
 * staff confere antes de encaminhar).
 */
/** yyyy-mm-dd da query → data de calendário (meia-noite UTC); senão null. */
function calendarParam(value: string | null): Date | null {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T00:00:00Z`)
    : null;
}

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const staff = await getStaff();
    if (!staff) throw new UnauthorizedError("Apenas usuários da gestão");

    const { id } = await params;
    // Mesmo período do filtro da conciliação (`?de=&ate=`), quando houver.
    const query = new URL(req.url).searchParams;
    const { fileName, pdf } = await container.rentStatements.generatePdf(
      id,
      {
        from: calendarParam(query.get("de")),
        through: calendarParam(query.get("ate")),
      },
      customerDebtOriginLabel,
    );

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
