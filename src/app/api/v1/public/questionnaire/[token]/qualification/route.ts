import { z } from "zod";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { guardPublicRate, parseClientSignals, requestSignals } from "../../../public-dto";
import { loadSession } from "../session";

export const OPTIONS = preflight;

type Ctx = { params: Promise<{ token: string }> };

const bodySchema = z.object({
  workApps: z.array(z.string()).default([]),
  appsExperience: z.string().default(""),
  incomeType: z.string().default(""),
  wantsOwnVehicle: z.boolean().default(true),
  signals: z.unknown().optional(),
});

/**
 * POST /api/v1/public/questionnaire/:token/qualification {workApps[],
 * appsExperience, incomeType, wantsOwnVehicle} → 204. Step 1: the answers go to
 * the lead and the plans open.
 */
export const POST = apiRoute<Ctx>(async (req, { params }) => {
  guardPublicRate(req, "public:questionnaire:step");
  const { token } = await params;
  const session = await loadSession(token);
  const body = bodySchema.parse(await readJsonBody(req));
  await container.questionnaire.saveQualification(token, {
    workApps: body.workApps.map((app) => app.trim()).filter(Boolean),
    appsExperience: body.appsExperience,
    incomeType: body.incomeType as never,
    wantsOwnVehicle: body.wantsOwnVehicle,
  });
  await container.leadSignals.record(
    session.leadId,
    "QUALIFICATION",
    "SITE",
    requestSignals(req.headers),
    parseClientSignals(body.signals),
  );
  return new Response(null, { status: 204 });
});
