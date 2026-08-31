import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { env } from "@/infra/config/env";

/**
 * Short link `/l/<code>` → redireciona pra landing pública com os UTMs do link
 * de campanha embutidos (last-touch) + `ref` (código, p/ atribuir ao link).
 * Código inválido cai na landing sem UTMs (não quebra a divulgação).
 */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ code: string }> },
) {
  const { code } = await params;
  const link = await container.crm.resolveLink(code);

  const target = new URL("/quero-alugar", env.APP_URL);
  if (link) {
    target.searchParams.set("utm_source", link.utmSource);
    target.searchParams.set("utm_medium", link.utmMedium);
    target.searchParams.set("utm_campaign", link.utmCampaign);
    if (link.utmTerm) target.searchParams.set("utm_term", link.utmTerm);
    if (link.utmContent) target.searchParams.set("utm_content", link.utmContent);
    target.searchParams.set("ref", link.code);
  }

  return NextResponse.redirect(target, { status: 302 });
}
