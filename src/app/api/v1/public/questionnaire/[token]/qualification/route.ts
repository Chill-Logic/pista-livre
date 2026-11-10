import { z } from "zod";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { guardPublicRate } from "../../../public-dto";
import { loadSession } from "../session";

export const OPTIONS = preflight;

type Ctx = { params: Promise<{ token: string }> };

const bodySchema = z.object({
  workApps: z.array(z.string()).default([]),
  appsExperience: z.string().default(""),
  incomeType: z.string().default(""),
  wantsOwnVehicle: z.boolean().default(true),
});

/**
 * POST /api/v1/public/questionnaire/:token/qualification {workApps[],
 * appsExperience, incomeType, wantsOwnVehicle} → 204. Step 1: the answers go to
 * the lead and the plans open.
 */
export const POST = apiRoute<Ctx>(async (req, { params }) => {
  guardPublicRate(req, "public:questionnaire:step");
  const { token } = await params;
  await loadSession(token);
  const body = bodySchema.parse(await req.json().catch(() => ({})));
  await container.questionnaire.saveQualification(token, {
    workApps: body.workApps.map((app) => app.trim()).filter(Boolean),
    appsExperience: body.appsExperience,
    incomeType: body.incomeType as never,
    wantsOwnVehicle: body.wantsOwnVehicle,
  });
  return new Response(null, { status: 204 });
});
