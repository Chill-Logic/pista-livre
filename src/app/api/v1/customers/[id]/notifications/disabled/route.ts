import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { customerNotificationsView } from "../notifications-view";

export const OPTIONS = preflight;

/**
 * PUT /api/v1/customers/:id/notifications/disabled {disabled: boolean} → the
 * notifications view. "Desligar todas as notificações": the customer's one
 * switch at Asaas (`notificationDisabled`); the per-event settings stay as
 * they are. Not linked → 422; Asaas refusing → 502.
 */
export const PUT = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  await container.customers.getById(id); // 404
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  if (typeof body.disabled !== "boolean") {
    throw new ValidationError("Dados inválidos", { disabled: "Informe se desliga (true) ou religa (false)" });
  }
  await container.asaasNotificationTemplates.setDisabled(id, body.disabled);
  return NextResponse.json(await customerNotificationsView(id));
});
