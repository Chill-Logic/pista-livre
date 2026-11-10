import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { guardPublicRate } from "../public-dto";

export const OPTIONS = preflight;

/**
 * GET /api/v1/public/landing → {data | null, publishedAt, company{name,
 * whatsapp | null}}: the PUBLISHED page (never the draft), for the site.
 */
export const GET = apiRoute(async (req) => {
  guardPublicRate(req, "public:landing", 120);
  const [published, company] = await Promise.all([
    container.landing.published(),
    container.company.getCurrent().catch(() => null),
  ]);
  const res = NextResponse.json({
    data: published?.publishedData ?? null,
    publishedAt: published?.publishedAt ?? null,
    company: {
      name: company?.tradeName || "Pista Livre",
      whatsapp: company?.whatsapp ? company.whatsapp.replace(/\D/g, "") || null : null,
    },
  });
  // Revalidated on every visit: a publication shows at once (catalogue and plans keep 60 s).
  res.headers.set("Cache-Control", "no-cache");
  return res;
});
