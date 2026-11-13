import { NextResponse } from "next/server";
import { env } from "@/infra/config/env";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { GUIDE_AREAS, SYSTEM_GUIDE, renderGuide } from "@/lib/ai-tools/system-guide";

export const OPTIONS = preflight;

/**
 * GET /api/v1/guide — the system's manual for the "Manual" screen: the same
 * sections the assistant (como_usar_o_sistema) and the Ctrl+K search read, in
 * chapter order. → `{ areas: string[], sections: [{id, area, title, keywords, text}] }`.
 * Staff only.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const urls = {
    gestao: env.SPA_GESTAO_URL.replace(/\/$/, ""),
    cliente: env.SPA_CLIENTE_URL.replace(/\/$/, ""),
  };
  const order = (area: string) => GUIDE_AREAS.indexOf(area as (typeof GUIDE_AREAS)[number]);
  const sections = SYSTEM_GUIDE.map((s, i) => ({ s, i }))
    .sort((a, b) => order(a.s.area) - order(b.s.area) || a.i - b.i)
    .map(({ s }) => ({ id: s.id, area: s.area, title: s.title, keywords: s.keywords, text: renderGuide(s, urls) }));
  return NextResponse.json({ areas: GUIDE_AREAS, sections });
});
