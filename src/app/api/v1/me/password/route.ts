import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { isDomainError, ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, issueApiToken, preflight, requireBearerCustomer } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * PUT /api/v1/me/password {currentPassword, newPassword (≥ 6)} → 200 {token}.
 * Same rule as the portal: the current one may still be the CPF (initial
 * password). Every older Bearer of the customer is revoked; the returned token
 * replaces the one in use. Wrong current → 422 `fields.currentPassword`; short
 * new → 422 `fields.newPassword`.
 */
export const PUT = apiRoute(async (req) => {
  const customer = await requireBearerCustomer(req);
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  try {
    await container.customers.changePassword({
      customerId: customer.id,
      currentPassword: body.currentPassword == null ? "" : String(body.currentPassword),
      newPassword: body.newPassword == null ? "" : String(body.newPassword),
    });
  } catch (error) {
    if (isDomainError(error) && error.message === "Senha atual incorreta") {
      throw new ValidationError(error.message, { currentPassword: error.message });
    }
    if (isDomainError(error) && error.message.startsWith("A nova senha")) {
      throw new ValidationError(error.message, { newPassword: error.message });
    }
    throw error;
  }
  return NextResponse.json({ token: await issueApiToken("customer", customer.id, "CUSTOMER") });
});
