import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import type { PixKeyType } from "@/core/reimbursements/reimbursement.entity";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { assertStaffDictBudget, toWalletDto } from "./wallet-dto";

export const OPTIONS = preflight;

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/v1/customers/:id/wallet → {items: [pix key]} — the customer's validated keys (staff view, e.g. backfill). */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  await container.customers.getById(id); // 404
  const methods = await container.wallet.listByCustomer(id);
  return NextResponse.json({
    items: methods.filter((m) => m.type === "PIX" && m.active).map(toWalletDto),
  });
});

/**
 * POST /api/v1/customers/:id/wallet {pixKeyType, pixKey, label?} → 201 pix key.
 * Validated via DICT before saving (not found → 422). Registering a key is NOT
 * moving money. Throttled with the preview (20/min per staff user).
 */
export const POST = apiRoute<Ctx>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  const { id } = await params;
  await container.customers.getById(id); // 404
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  assertStaffDictBudget(staff.id);
  const method = await container.wallet.addPixMethod({
    customerId: id,
    pixKey: String(body.pixKey ?? ""),
    pixKeyType: String(body.pixKeyType ?? "") as PixKeyType,
    label: String(body.label ?? ""),
  });
  return NextResponse.json(toWalletDto(method), { status: 201 });
});
