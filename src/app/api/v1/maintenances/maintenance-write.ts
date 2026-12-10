import { ValidationError } from "@/core/shared/errors";

const optNumber = (v: unknown): number | null | unknown =>
  v === "" || v == null ? null : typeof v === "string" ? Number(v) : v;

/**
 * JSON body → the core input (same fields the gestão form reads). The core
 * schema validates; only the missing date is said here, as the gestão does
 * (Zod would report an invalid date generically).
 */
export function readMaintenanceBody(body: Record<string, unknown>) {
  const performedAt = typeof body.performedAt === "string" ? body.performedAt.trim() : "";
  if (!performedAt) {
    const message = "Informe a data da manutenção";
    throw new ValidationError(message, { performedAt: message });
  }
  const services = Array.isArray(body.services) ? body.services.map(String) : [];
  const details =
    body.serviceDetails && typeof body.serviceDetails === "object"
      ? Object.fromEntries(
          Object.entries(body.serviceDetails as Record<string, unknown>)
            .filter(([code, v]) => services.includes(code) && String(v ?? "").trim())
            .map(([code, v]) => [code, String(v).trim()]),
        )
      : {};
  const mileage = optNumber(typeof body.mileage === "string" ? body.mileage.replace(/\D/g, "") : body.mileage);
  if (mileage == null) {
    const message = "Informe o km do painel";
    throw new ValidationError(message, { mileage: message });
  }
  return {
    type: body.type,
    performedAt: new Date(performedAt),
    services,
    serviceDetails: Object.keys(details).length ? details : null,
    mileage,
    cost: optNumber(body.cost),
    provider: body.provider == null ? "" : String(body.provider),
    description: body.description == null ? "" : String(body.description),
    // Who paid the shop: absent = COMPANY on create / keep on edit.
    ...(typeof body.paidBy === "string" && body.paidBy ? { paidBy: body.paidBy } : {}),
    // Only on edit (create reads it apart): absent = keep, "" / null = unlink.
    ...("rentalId" in body ? { rentalId: body.rentalId == null ? null : String(body.rentalId) } : {}),
  };
}
