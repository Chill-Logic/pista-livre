import { auth } from "@/lib/auth";
import { container } from "@/infra/container";

/** YYYY-MM-DD (servidor roda em UTC). */
function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/**
 * Extrato OFICIAL do banco Inter em PDF — o documento que reconcilia por conta,
 * do jeito que o contador espera receber. É o único PDF que sobrou aqui: o
 * extrato gerencial (com as nossas descrições) virou planilha, exportada e
 * guardada em `/gestao/financeiro/extrato`. Staff-only.
 */
export async function GET(req: Request) {
  const session = await auth();
  if (!session?.user || session.user.kind === "customer") {
    return new Response("Unauthorized", { status: 401 });
  }

  const url = new URL(req.url);
  const today = new Date();
  const start =
    url.searchParams.get("inicio") ||
    isoDate(new Date(today.getTime() - 30 * 86400000));
  const end = url.searchParams.get("fim") || isoDate(today);

  try {
    const pdf = await container.bankReader.exportStatementPdf({ start, end });
    return new Response(new Uint8Array(pdf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="extrato-inter-${start}_a_${end}.pdf"`,
      },
    });
  } catch (e) {
    const msg =
      e instanceof Error ? e.message : "Falha ao exportar o extrato do Inter";
    return new Response(msg, { status: 502 });
  }
}
