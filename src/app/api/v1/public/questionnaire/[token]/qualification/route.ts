import { z } from "zod";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { parseClientSignals, requestSignals, visitorIdOf } from "../../../public-dto";
import { guardStep, loadSession } from "../session";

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
  const body = bodySchema.parse(await readJsonBody(req));
  await guardStep(req, "public:questionnaire:step", visitorIdOf(body.signals));
  const { token } = await params;
  const session = await loadSession(token);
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
