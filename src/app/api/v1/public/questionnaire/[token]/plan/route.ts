import { z } from "zod";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { guardPublicRate } from "../../../public-dto";
import { loadSession } from "../session";

export const OPTIONS = preflight;

type Ctx = { params: Promise<{ token: string }> };

const bodySchema = z.object({ planId: z.string().min(1, "Escolha um plano") });

/** POST /api/v1/public/questionnaire/:token/plan {planId} → 204. Step 2. */
export const POST = apiRoute<Ctx>(async (req, { params }) => {
  guardPublicRate(req, "public:questionnaire:step");
  const { token } = await params;
  await loadSession(token);
  const { planId } = bodySchema.parse(await readJsonBody(req));
  await container.questionnaire.choosePlan(token, planId);
  return new Response(null, { status: 204 });
});
