import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toCampaignLinkDto } from "./campaign-link-dto";

export const OPTIONS = preflight;

/** GET /api/v1/crm/campaign-links → {items[{id, code, url, label, channel, channelLabel, utm*, isTest, active, createdAt}]}. */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const links = await container.crm.listCampaignLinks();
  return NextResponse.json({ items: links.map(toCampaignLinkDto) });
});

/**
 * POST /api/v1/crm/campaign-links {label, channel (key of options.channels),
 * utmCampaign, utmSource?, utmMedium?, utmTerm?, utmContent?, isTest?} → 201
 * link. The channel preset fills source/medium ("outro" needs them typed);
 * `isTest` = sandbox: every lead that comes through is a test lead.
 */
export const POST = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const b = (await readJsonBody(req)) as Record<string, unknown>;
  const str = (v: unknown) => (v == null ? "" : String(v));
  const link = await container.crm.createCampaignLink({
    label: str(b.label),
    channel: str(b.channel),
    utmSource: str(b.utmSource),
    utmMedium: str(b.utmMedium),
    utmCampaign: str(b.utmCampaign),
    utmTerm: str(b.utmTerm) || null,
    utmContent: str(b.utmContent) || null,
    isTest: b.isTest === true,
  });
  return NextResponse.json(toCampaignLinkDto(link), { status: 201 });
});
