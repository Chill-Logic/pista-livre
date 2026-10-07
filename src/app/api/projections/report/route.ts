import { container } from "@/infra/container";
import { getStaff } from "@/lib/staff-auth";
import { toErrorResponse } from "@/lib/http";
import { UnauthorizedError } from "@/core/shared/errors";

/**
 * Relatório técnico da projeção em PDF — o documento que vai para o contador
 * (ou para um investidor). O cenário vem no `?sim=`, o mesmo que a tela de
 * Projeções mantém na URL, então o PDF é exatamente o que o sócio está vendo.
 *
 * Staff-only: o middleware não cobre `/api/*`, a rota se defende sozinha. Abre
 * inline (o usuário revisa antes de encaminhar).
 */
export async function GET(req: Request) {
  try {
    const staff = await getStaff();
    if (!staff) throw new UnauthorizedError("Apenas usuários da gestão");

    const sim = new URL(req.url).searchParams.get("sim") ?? undefined;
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
  } catch (error) {
    return toErrorResponse(error);
  }
}
