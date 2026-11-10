import type { SupplierInput } from "@/core/suppliers/supplier.dto";
import type { Supplier } from "@/core/suppliers/supplier.entity";
import { ValidationError } from "@/core/shared/errors";
import { monthKeyOf } from "@/core/shared/month";
import { container } from "@/infra/container";

const monthOrNull = (date: Date | null) => (date ? monthKeyOf(date) : null);

/**
 * JSON body → the core input; `active` defaults to true, like the schema.
 * On an update, a field the body leaves out keeps its current value: a client
 * that predates billing/dueDay/startsOn/endsOn (or currency/paymentMethod/
 * paymentCardId) must not wipe them.
 */
export function readSupplierBody(
  body: Record<string, unknown>,
  current?: Supplier,
): SupplierInput {
  const pick = <T>(key: string, fallback: T): unknown =>
    key in body ? body[key] : fallback;
  return {
    name: body.name == null ? "" : String(body.name),
    scope: body.scope as never,
    monthlyAmount: (body.monthlyAmount ?? 0) as number,
    active: typeof body.active === "boolean" ? body.active : true,
    billing: (pick("billing", current?.billing ?? "SINGLE") ?? "SINGLE") as never,
    dueDay: pick("dueDay", current?.dueDay ?? null) as never,
    startsOn: pick("startsOn", monthOrNull(current?.startsOn ?? null)) as never,
    endsOn: pick("endsOn", monthOrNull(current?.endsOn ?? null)) as never,
    currency: (pick("currency", current?.currency ?? "BRL") ?? "BRL") as never,
    paymentMethod: pick("paymentMethod", current?.paymentMethod ?? null) as never,
    paymentCardId: pick("paymentCardId", current?.paymentCardId ?? null) as never,
  };
}

/** A non-negative amount from the body, or 422 on `monthlyAmount`. */
export function amountFrom(body: Record<string, unknown>): number {
  const n = typeof body.monthlyAmount === "string" ? Number(body.monthlyAmount) : body.monthlyAmount;
  if (typeof n !== "number" || !Number.isFinite(n) || n < 0) {
    throw new ValidationError("Dados inválidos", { monthlyAmount: "Valor inválido" });
  }
  return n;
}

/** Vehicle links only exist on VEHICLE-scope suppliers (as in the gestão). */
export async function vehicleSupplierOrFail(id: string) {
  const supplier = await container.suppliers.getById(id); // 404
  if (supplier.scope !== "VEHICLE") {
    throw new ValidationError("Fornecedor da empresa não tem vínculo com veículo");
  }
  return supplier;
}
