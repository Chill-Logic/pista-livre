import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { customerNotificationsView } from "./notifications-view";

export const OPTIONS = preflight;

type Ctx = { params: Promise<{ id: string }> };

/**
 * GET /api/v1/customers/:id/notifications → {items, slots, linked,
 * suggestedPeriod, error}. The customer's Asaas notifications (read-through):
 * `slots` = the same 8 blocks of the templates ("para mim" / "para o
 * cliente", days), `items` = the raw list (older clients). Not in Asaas →
 * linked:false. Asaas down → `error`.
 */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  return NextResponse.json(await customerNotificationsView(id));
});

/**
 * PUT /api/v1/customers/:id/notifications {slots} (or the older {items[…]})
 * → the GET body. Rewrites them at Asaas (explicit staff action — a hand edit
 * lasts until the next automatic template). Not in Asaas → 422; Asaas
 * refusing → 502.
 */
export const PUT = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  const customer = await container.customers.getById(id); // 404
  const body = (await readJsonBody(req)) as Record<string, unknown>;

  if (body.slots && typeof body.slots === "object") {
    if (!customer.asaasCustomerId) {
      throw new ValidationError("Cliente ainda não vinculado ao Asaas — vincule antes.");
    }
    await container.asaasNotificationTemplates.writeSlots(
      customer.asaasCustomerId,
      body.slots as never,
    );
    return NextResponse.json(await customerNotificationsView(id));
  }

  if (!Array.isArray(body.items)) {
    throw new ValidationError("Dados inválidos", { items: "Envie as notificações" });
  }
  const items = body.items.map((raw) => {
    const n = (raw ?? {}) as Record<string, unknown>;
    return {
      id: String(n.id ?? ""),
      enabled: n.enabled === true,
      emailEnabledForCustomer: n.emailEnabledForCustomer === true,
      smsEnabledForCustomer: n.smsEnabledForCustomer === true,
      whatsappEnabledForCustomer: n.whatsappEnabledForCustomer === true,
      phoneCallEnabledForCustomer: n.phoneCallEnabledForCustomer === true,
      scheduleOffset: Number(n.scheduleOffset ?? 0) || 0,
    };
  });
  await container.billing.updateNotifications(id, items);
  return NextResponse.json(await customerNotificationsView(id));
});
