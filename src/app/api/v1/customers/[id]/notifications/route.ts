import { NextResponse } from "next/server";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

type Ctx = { params: Promise<{ id: string }> };

/**
 * GET /api/v1/customers/:id/notifications → {items[{id, event, enabled,
 * emailEnabledForCustomer, smsEnabledForCustomer, whatsappEnabledForCustomer,
 * phoneCallEnabledForCustomer, scheduleOffset}], linked, error}. The customer's
 * Asaas notifications by event (read-through). Not in Asaas → `linked: false`,
 * items []. Asaas down → items [] + `error`.
 */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  const customer = await container.customers.getById(id); // 404
  try {
    const items = await container.billing.listNotifications(id);
    return NextResponse.json({ items, linked: Boolean(customer.asaasCustomerId), error: null });
  } catch (e) {
    return NextResponse.json({
      items: [],
      linked: Boolean(customer.asaasCustomerId),
      error: (e as Error).message || "Asaas indisponível",
    });
  }
});

/**
 * PUT /api/v1/customers/:id/notifications {items[{id, enabled,
 * emailEnabledForCustomer, smsEnabledForCustomer, whatsappEnabledForCustomer,
 * phoneCallEnabledForCustomer, scheduleOffset}]} → GET body. Rewrites them at
 * Asaas (explicit staff action). Not in Asaas → 422; Asaas refusing → 502.
 */
export const PUT = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  await container.customers.getById(id); // 404
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (!Array.isArray(body.items)) {
    throw new ValidationError("Dados inválidos", { items: "Envie a lista de notificações" });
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
  return NextResponse.json({
    items: await container.billing.listNotifications(id),
    linked: true,
    error: null,
  });
});
