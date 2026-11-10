import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { env } from "@/infra/config/env";
import { channelPreset } from "@/core/crm/channel-presets";

/**
 * Short link `/l/<code>` → redireciona pro destino do canal (landing de contato
 * ou questionário de qualificação, no SPA do cliente) com os UTMs do link embutidos (last-touch) +
 * `ref` (código, p/ atribuir ao link). Código inválido cai na landing sem UTMs
 * (não quebra a divulgação).
 */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ code: string }> },
) {
  const { code } = await params;
  const link = await container.crm.resolveLink(code);

  const path =
    channelPreset(link?.channel ?? "")?.target === "questionnaire"
      ? "/questionario"
      : "/quero-alugar";
  const target = new URL(path, env.SPA_CLIENTE_URL);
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
