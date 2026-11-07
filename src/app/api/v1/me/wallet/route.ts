import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerCustomer } from "@/lib/api-v1";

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
