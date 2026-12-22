import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { buildHandoffLink } from "@/lib/questionnaire-handoff";
import { APPS_EXPERIENCE_OPTIONS, INCOME_TYPE_OPTIONS, WORK_APP_OPTIONS } from "@/core/crm/lead.entity";
import { DEFAULT_NATIONALITY, MARITAL_STATUSES } from "@/core/customers/customer.entity";
import { publicContact } from "@/core/questionnaire/questionnaire.entity";
import { availableFleet, guardPublicRate, planCard } from "../../public-dto";
import { loadSession } from "./session";

export const OPTIONS = preflight;

type Ctx = { params: Promise<{ token: string }> };

/**
 * GET /api/v1/public/questionnaire/:token → the step and what it needs:
 * `{step: QUALIFICATION|PLANS|REGISTRATION|DONE, firstName, options, plans,
 * fleet, plan, defaults, whatsappUrl}`. Unknown and expired tokens give the
 * same 410 (QUESTIONNAIRE_UNAVAILABLE): the public never learns which.
 */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  guardPublicRate(req, "public:questionnaire", 60);
  const { token } = await params;
  const session = await loadSession(token);

  const lead = session.leadId ? await container.crm.getLead(session.leadId).catch(() => null) : null;
  // Only what THIS visitor typed (or the lead, on a link the team sent).
  const contact = publicContact(session, lead);
  const firstName = contact.name.split(" ")[0] || null;
  const chosen = session.planId ? await container.plans.findById(session.planId) : null;

  const [plans, fleet] =
    session.step === "PLANS"
      ? await Promise.all([container.questionnaire.listPlans(), availableFleet().catch(() => [])])
      : [[], []];
  const handoff =
    session.step === "DONE"
      ? await container.questionnaire.handoff(token).then(buildHandoffLink).catch(() => null)
      : null;

  return NextResponse.json({
    step: session.step,
    firstName,
    options: {
      workApps: WORK_APP_OPTIONS,
      appsExperience: APPS_EXPERIENCE_OPTIONS.map((o) => ({ value: o.code, label: o.label })),
      incomeType: INCOME_TYPE_OPTIONS.map((o) => ({ value: o.code, label: o.label })),
      maritalStatus: MARITAL_STATUSES,
      defaultNationality: DEFAULT_NATIONALITY,
    },
    plans: plans.map(planCard),
    fleet,
    plan: chosen ? planCard(chosen) : null,
    defaults: { name: contact.name, email: contact.email ?? "", phone: contact.phone },
    whatsappUrl: handoff?.url ?? null,
  });
});
