import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { TEMPLATE_PERIODS, type TemplatePeriod } from "@/core/payments/notification-template";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { customerNotificationsView } from "../notifications-view";

export const OPTIONS = preflight;

/**
 * POST /api/v1/customers/:id/notifications/apply-template {period?} → the
 * notifications view. Rewrites the customer's Asaas notifications with the
 * template (WEEKLY/MONTHLY/DAILY; absent = the periodicity of their live
 * rental). Not linked / no live rental → 422; Asaas refusing → 502.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  await container.customers.getById(id); // 404
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const period = (TEMPLATE_PERIODS as readonly string[]).includes(String(body.period))
    ? (body.period as TemplatePeriod)
    : null;
  const applied = await container.asaasNotificationTemplates.applyToCustomer(id, period);
  return NextResponse.json({ ...(await customerNotificationsView(id)), applied });
});
