import {
  appsExperienceLabel,
  incomeTypeLabel,
  lostReasonLabel,
  type Lead,
  type LeadTouch,
} from "@/core/crm/lead.entity";

/** Origin of a lead as the gestão shows it: first-touch utm_source, else "direto". */
export function leadSource(lead: Lead): string {
  return lead.first.utmSource ?? "direto";
}

function toTouchDto(t: LeadTouch) {
  return {
    utmSource: t.utmSource ?? null,
    utmMedium: t.utmMedium ?? null,
    utmCampaign: t.utmCampaign ?? null,
    utmTerm: t.utmTerm ?? null,
    utmContent: t.utmContent ?? null,
    referrer: t.referrer ?? null,
    landing: t.landing ?? null,
    touchAt: t.touchAt ?? null,
  };
}

/** A lead in the CRM list. */
export function toLeadListDto(l: Lead) {
  return {
    id: l.id,
    name: l.name,
    phone: l.phone,
    email: l.email,
    status: l.status,
    isTest: l.isTest,
    /** Model we work with, or the free-text suggestion (the "desire map"). */
    interest: l.desiredModelName ?? l.desiredVehicle ?? null,
    source: leadSource(l),
    campaign: l.first.utmCampaign ?? null,
    campaignLabel: l.campaignLabel ?? null,
    customerId: l.customerId,
    reopenedFromId: l.reopenedFromId,
    createdAt: l.createdAt,
  };
}

/**
 * The lead detail. Qualification and loss reasons carry their PT labels: the
 * option lists live in the CRM entity, not in `/labels`.
 */
export function toLeadDetailDto(l: Lead) {
  return {
    ...toLeadListDto(l),
    desiredModelId: l.desiredModelId,
    desiredVehicle: l.desiredVehicle,
    notes: l.notes,
    lostReasons: l.lostReasons.map((code) => ({
      code,
      label: lostReasonLabel(code),
    })),
    lostReason: l.lostReason,
    reopenReason: l.reopenReason,
    qualification: l.qualifiedAt
      ? {
          workApps: l.workApps,
          appsExperience: l.appsExperience,
          appsExperienceLabel: appsExperienceLabel(l.appsExperience),
          incomeType: l.incomeType,
          incomeTypeLabel: incomeTypeLabel(l.incomeType),
          wantsOwnVehicle: l.wantsOwnVehicle,
          qualifiedAt: l.qualifiedAt,
        }
      : null,
    first: toTouchDto(l.first),
    last: toTouchDto(l.last),
    updatedAt: l.updatedAt,
  };
}
