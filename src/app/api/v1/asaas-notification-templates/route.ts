import { NextResponse } from "next/server";
import { SLOT_OFFSETS } from "@/core/payments/notification-template";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * GET /api/v1/asaas-notification-templates → {items[{period: WEEKLY|MONTHLY|
 * DAILY, slots, updatedAt}], offsets}. The Asaas notification template of each
 * rental periodicity: 8 blocks (CREATED, UPDATED, DUE_BEFORE, DUE_TODAY,
 * LINHA, OVERDUE, OVERDUE_REPEAT, RECEIVED), each with "para mim"
 * (providerEmail/providerSms) and "para o cliente" (customerWhatsapp/Email/
 * Sms/PhoneCall) and the `offset` (days before / every N days). Never saved =
 * the default. `offsets` = the days Asaas offers per block.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  return NextResponse.json({
    items: await container.asaasNotificationTemplates.all(),
    offsets: SLOT_OFFSETS,
  });
});
