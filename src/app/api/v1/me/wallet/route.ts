import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import type { PixKeyType } from "@/core/reimbursements/reimbursement.entity";
import { apiRoute, preflight, requireBearerCustomer } from "@/lib/api-v1";
import { assertCustomerMayUsePix } from "@/lib/wallet-access";
import { assertDictBudget } from "../me-write";

export const OPTIONS = preflight;

/**
 * GET /api/v1/me/wallet → the customer's pix keys (validated via DICT on
 * registration). Card is schema-only scaffold — never exposed.
 */
export const GET = apiRoute(async (req) => {
  const customer = await requireBearerCustomer(req);
  const methods = await container.wallet.listByCustomer(customer.id);
  return NextResponse.json({
    items: methods
      .filter((m) => m.type === "PIX" && m.active)
      .map((m) => ({
        id: m.id,
        label: m.label,
        isDefault: m.isDefault,
        pixKey: m.pixKey,
        pixKeyType: m.pixKeyType,
        ownerName: m.ownerName,
        ownerDocument: m.ownerDocument,
        bank: m.bank,
        validatedAt: m.validatedAt,
      })),
  });
});

/**
 * POST /api/v1/me/wallet {pixKeyType (CPF|CNPJ|EMAIL|PHONE|EVP), pixKey, label?}
 * → 201 {id}. Validated via DICT before saving (the snapshot of the owner is
 * what staff and customer see); key not found → 422. Throttled with the
 * preview (15/min). First key becomes the default.
 */
export const POST = apiRoute(async (req) => {
  const customer = await requireBearerCustomer(req);
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  await assertCustomerMayUsePix(customer.id);
  assertDictBudget(customer.id);
  const method = await container.wallet.addPixMethod({
    customerId: customer.id,
    pixKey: String(body.pixKey ?? ""),
    pixKeyType: String(body.pixKeyType ?? "") as PixKeyType,
    label: String(body.label ?? ""),
  });
  return NextResponse.json({ id: method.id }, { status: 201 });
});
