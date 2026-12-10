import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { TEMPLATE_PERIODS, type TemplatePeriod } from "@/core/payments/notification-template";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { requireNotificationAdmin } from "../../notifications/notification-dto";

export const OPTIONS = preflight;

/**
 * PUT /api/v1/asaas-notification-templates/:period {slots} → {period, slots}.
 * ADMIN only. Saves the template (missing blocks keep the default; an offset
 * Asaas does not offer falls back). It does not touch customers already set:
 * it applies on the next trigger (rental created/activated, periodicity
 * changed) or by "Aplicar modelo" on the customer.
 */
export const PUT = apiRoute<{ params: Promise<{ period: string }> }>(async (req, { params }) => {
  const admin = await requireNotificationAdmin(req);
  const { period } = await params;
  if (!(TEMPLATE_PERIODS as readonly string[]).includes(period)) {
    throw new ValidationError("Modelo inexistente");
  }
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const slots = await container.asaasNotificationTemplates.save(
    period as TemplatePeriod,
    body.slots,
    admin.id,
  );
  return NextResponse.json({ period, slots });
});
