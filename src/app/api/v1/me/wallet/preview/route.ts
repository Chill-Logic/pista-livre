import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import type { PixKeyType } from "@/core/reimbursements/reimbursement.entity";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerCustomer } from "@/lib/api-v1";
import { assertCustomerMayUsePix } from "@/lib/wallet-access";
import { assertDictBudget } from "../../me-write";

export const OPTIONS = preflight;

/**
 * POST /api/v1/me/wallet/preview {pixKeyType, pixKey} → {ownerName, bank,
 * ownerDocument (masked)} — "vai para: Fulano — Banco X" before saving. Not
 * found → 422 `fields.pixKey`. Throttled (15/min per customer, with POST).
 */
export const POST = apiRoute(async (req) => {
  const customer = await requireBearerCustomer(req);
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  await assertCustomerMayUsePix(customer.id);
  assertDictBudget(customer.id);
  const owner = await container.wallet.previewPixKey(
    String(body.pixKeyType ?? "") as PixKeyType,
    String(body.pixKey ?? ""),
  );
  if (!owner) {
    const message = "Não encontramos essa chave. Confira o tipo e o número.";
    throw new ValidationError(message, { pixKey: message });
  }
  return NextResponse.json({
    ownerName: owner.ownerName,
    bank: owner.bank ?? null,
    ownerDocument: owner.ownerDocument ?? null,
  });
});
