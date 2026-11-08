import { container } from "@/infra/container";
import { getStaff } from "@/lib/staff-auth";
import { getCustomer } from "@/lib/customer-auth";
import { toErrorResponse } from "@/lib/http";
import { NotFoundError, UnauthorizedError } from "@/core/shared/errors";
import { customerDebtOriginLabel, terminationReasonsLabel } from "@/lib/labels";

/**
 * Extrato do aluguel em PDF: o staff (qualquer locação) ou o PRÓPRIO locatário
 * (só a dele — de outra, 404 como no portal). O middleware não cobre `/api/*`,
 * a rota se defende sozinha. Abre inline.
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
    const { id } = await params;
    const isStaff = Boolean(await getStaff());
    if (!isStaff) {
      const customer = await getCustomer();
      if (!customer) throw new UnauthorizedError("Faça login para ver o extrato");
      const rental = await container.rentals.getById(id);
      if (rental.customer.id !== customer.id) throw new NotFoundError("Locação", id);
    }

    // Mesmo período do filtro da conciliação (`?de=&ate=`), quando houver, e
    // o modelo (`?modelo=dia` = cada pix no dia em que caiu; senão saldo devedor).
    const query = new URL(req.url).searchParams;
    const { fileName, pdf } = await container.rentStatements.generatePdf(
      id,
      {
        from: calendarParam(query.get("de")),
        through: calendarParam(query.get("ate")),
        // Why it was terminated is for the staff only.
        terminationReasonsLabel: isStaff ? terminationReasonsLabel : undefined,
        mode: query.get("modelo") === "dia" ? "BY_DAY" : "OLDEST",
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
