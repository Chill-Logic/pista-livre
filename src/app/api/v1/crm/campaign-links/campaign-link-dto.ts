import type { CampaignLink } from "@/core/crm/campaign-link.entity";
import { channelLabel } from "@/core/crm/channel-presets";
import { env } from "@/infra/config/env";

/** A trackable campaign link; `url` is the short link to publish (`/l/<code>`). */
export function toCampaignLinkDto(l: CampaignLink) {
  return {
    id: l.id,
    code: l.code,
    url: `${env.APP_URL}/l/${l.code}`,
    label: l.label,
    channel: l.channel,
    channelLabel: channelLabel(l.channel),
    utmSource: l.utmSource,
    utmMedium: l.utmMedium,
    utmCampaign: l.utmCampaign,
    utmTerm: l.utmTerm,
    utmContent: l.utmContent,
    isTest: l.isTest,
    active: l.active,
    createdAt: l.createdAt,
  };
}
