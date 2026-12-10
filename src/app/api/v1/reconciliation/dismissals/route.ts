import { container } from "@/infra/container";
import { readJsonBody } from "@/lib/read-json-body";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * POST /api/v1/reconciliation/dismissals {bankKey, targetKey} → 204.
 * "Não é este": the pair never comes back as a suggestion. `targetKey` is the
 * target's `key` (`receipt:<rentalId>` / `settle:<paymentId>`) or `line` to
 * ignore the whole pix ("ignorar este pix"). Idempotent. Staff.
 */
export const POST = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  await container.reconciliation.dismiss({
    bankKey: typeof body.bankKey === "string" ? body.bankKey : "",
    targetKey: typeof body.targetKey === "string" ? body.targetKey : "",
    userId: staff.id,
  });
  return new Response(null, { status: 204 });
});
