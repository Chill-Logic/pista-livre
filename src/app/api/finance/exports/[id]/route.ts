import { container } from "@/infra/container";
import { getStaff } from "@/lib/staff-auth";
import { toErrorResponse } from "@/lib/http";
import { UnauthorizedError } from "@/core/shared/errors";

const XLSX =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function sanitizeFilename(name: string): string {
  return name.replace(/["\r\n\\]/g, "").slice(0, 200);
}

/**
 * Baixa uma exportação JÁ FEITA — o mesmo arquivo que foi gerado na época, com
 * o mesmo nome (é por isso que ele fica salvo, e não regerado: o extrato é
 * read-through e o provedor pode devolver outra coisa amanhã).
 *
 * Staff-only: o middleware não cobre `/api/*`, então a rota se defende sozinha.
 */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const staff = await getStaff();
    if (!staff) throw new UnauthorizedError("Apenas usuários da gestão");

    const { id } = await params;
    const { record, bytes } = await container.statements.readExport(id);

    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": XLSX,
        "Content-Disposition": `attachment; filename="${sanitizeFilename(record.fileName)}"`,
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}
