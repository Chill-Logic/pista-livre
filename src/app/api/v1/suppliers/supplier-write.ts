import type { SupplierInput } from "@/core/suppliers/supplier.dto";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";

/** JSON body → the core input; `active` defaults to true, like the schema. */
export function readSupplierBody(body: Record<string, unknown>): SupplierInput {
  return {
    name: body.name == null ? "" : String(body.name),
    scope: body.scope as never,
    monthlyAmount: (body.monthlyAmount ?? 0) as number,
    active: typeof body.active === "boolean" ? body.active : true,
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
