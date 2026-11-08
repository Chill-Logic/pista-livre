import { isRentalClosed } from "@/core/rentals/rental.entity";
import { ConflictError, ValidationError } from "@/core/shared/errors";
import { hitRateLimit } from "@/lib/rate-limit";
import { ownRental } from "./me-dto";

/**
 * The customer's own rental, still open — the portal is read-only once it
 * closes (same rule as /area-cliente). Not yours → 404; closed → 409.
 */
export async function ownOpenRental(rentalId: string, customerId: string) {
  const rental = await ownRental(rentalId, customerId);
  if (isRentalClosed(rental.status)) {
    throw new ConflictError("Locação encerrada — bloqueado");
  }
  return rental;
}

/** multipart/form-data or 422. */
export async function readForm(req: Request): Promise<FormData> {
  return req.formData().catch(() => {
    throw new ValidationError("Envie multipart/form-data");
  });
}

/** Non-empty files of a multipart field (repeatable: `files`). */
export function filesOf(form: FormData, field: string): File[] {
  return form
    .getAll(field)
    .filter((f): f is File => f instanceof File && f.size > 0);
}

/** Multipart booleans: "true"/"1"/"on" (a checked box) → true; else false. */
export function formFlag(value: FormDataEntryValue | null): boolean {
  return typeof value === "string" && ["true", "1", "on"].includes(value.toLowerCase());
}

/**
 * Same DICT throttle as the portal (15/min per customer): the lookup is free
 * but rate-limited at the provider, and unthrottled it enumerates keys.
 */
export function assertDictBudget(customerId: string): void {
  const rl = hitRateLimit(`dict:customer:${customerId}`, { limit: 15, windowMs: 60_000 });
  if (!rl.allowed) {
    throw new ValidationError("Muitas consultas. Aguarde um instante.");
  }
}
