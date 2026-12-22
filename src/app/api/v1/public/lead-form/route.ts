import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { turnstileSiteKey } from "@/lib/turnstile";
import { guardPublicRate, stockModels } from "../public-dto";

export const OPTIONS = preflight;

/**
 * GET /api/v1/public/lead-form → {companyName, models[{id, label}],
 * turnstileSiteKey (null = anti-robot challenge off)}. No
 * Bearer: what /quero-alugar and /questionario show before anyone says who
 * they are. Best effort: without the stock the form still works.
 */
export const GET = apiRoute(async (req) => {
  guardPublicRate(req, "public:lead-form", 60);
  const [company, models] = await Promise.all([
    container.company.getCurrent().catch(() => null),
    stockModels().catch(() => []),
  ]);
  return NextResponse.json({
    companyName: company?.tradeName || "Pista Livre",
    models,
    turnstileSiteKey: turnstileSiteKey(),
  });
});
