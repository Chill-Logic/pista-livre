import { container } from "@/infra/container";
import { getStaff } from "@/lib/staff-auth";
import { isDomainError } from "@/core/shared/errors";

// Chromium (Puppeteer) needs the Node runtime, and the body is dynamic.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Renders the current contract HTML to a PDF for PREVIEW — returns the bytes
 * inline, persisting nothing. Staff-only (route handlers self-defend; the
 * middleware doesn't cover /api/*).
 */
export async function POST(req: Request): Promise<Response> {
  const staff = await getStaff();
  if (!staff) return new Response("Unauthorized", { status: 401 });

  let html = "";
  try {
    const body = (await req.json()) as { html?: unknown };
    html = String(body.html ?? "");
  } catch {
    return new Response("Corpo inválido", { status: 400 });
  }

  try {
    const pdf = await container.contracts.renderPreview(html);
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'inline; filename="contrato-previa.pdf"',
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (isDomainError(error)) {
      return new Response(error.message, { status: 400 });
    }
    return new Response("Falha ao gerar a prévia do PDF", { status: 500 });
  }
}
