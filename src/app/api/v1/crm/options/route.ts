import { NextResponse } from "next/server";
import { CHANNEL_PRESETS, STAFF_LEAD_ORIGINS } from "@/core/crm/channel-presets";
import {
  APPS_EXPERIENCE_OPTIONS,
  INCOME_TYPE_OPTIONS,
  LEAD_LOST_REASONS,
  SDR_ACTIVITY_TYPES,
  SELECTABLE_LEAD_STATUSES,
  WORK_APP_OPTIONS,
} from "@/core/crm/lead.entity";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * GET /api/v1/crm/options → the CRM forms' vocabularies: origins for a staff
 * lead, selectable stages, SDR activity types, loss reasons and the
 * qualification options. Labels of stages/activities come from /labels.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  return NextResponse.json({
    origins: STAFF_LEAD_ORIGINS.map((o) => ({ key: o.key, label: o.label })),
    /** Campaign link channels: the preset fills utm source/medium. */
    channels: CHANNEL_PRESETS.map((c) => ({
      key: c.key,
      label: c.label,
      utmSource: c.utmSource,
      utmMedium: c.utmMedium,
    })),
    statuses: SELECTABLE_LEAD_STATUSES,
    activityTypes: SDR_ACTIVITY_TYPES,
    lostReasons: LEAD_LOST_REASONS,
    workApps: WORK_APP_OPTIONS,
    appsExperience: APPS_EXPERIENCE_OPTIONS,
    incomeTypes: INCOME_TYPE_OPTIONS,
  });
});
