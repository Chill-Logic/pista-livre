import type { CreateCustomerInput } from "@/core/customers/customer.dto";
import { DEFAULT_NATIONALITY } from "@/core/customers/customer.entity";
import { container } from "@/infra/container";

const TEXT_FIELDS = [
  "name",
  "email",
  "phone",
  "document",
  "maritalStatus",
  "profession",
  "birthDate",
  "rg",
  "emergencyContactName",
  "emergencyContactRelation",
  "emergencyContactPhone",
  "emergencyContactEmail",
  "addressLine",
  "addressNumber",
  "neighborhood",
  "complement",
  "city",
  "state",
  "zip",
] as const;

/**
 * JSON body → the same input the gestão form builds: every field as a string
 * (missing = ""), nationality fixed (see DEFAULT_NATIONALITY). Validation is the
 * core schema's, so messages and rules match the gestão exactly.
 */
export function readCustomerBody(body: Record<string, unknown>): CreateCustomerInput {
  const input: Record<string, string> = { nationality: DEFAULT_NATIONALITY };
  for (const key of TEXT_FIELDS) {
    const v = body[key];
    input[key] = v == null ? "" : String(v);
  }
  return input as unknown as CreateCustomerInput;
}

/**
 * Pushes the customer to Asaas (find-or-create by CPF + full profile, so it's
 * NF-ready). Best-effort, like the gestão: a provider failure never undoes the
 * local save — it comes back as `{ synced: false, error }` for the UI to warn.
 */
export async function syncCustomerToAsaas(
  customerId: string,
): Promise<{ synced: true } | { synced: false; error: string }> {
  try {
    await container.billing.pushCustomerToAsaas(customerId);
    return { synced: true };
  } catch (error) {
    console.warn("[asaas] pushCustomerToAsaas (api v1) failed:", error);
    return {
      synced: false,
      error:
        error instanceof Error && error.message
          ? error.message
          : "Falha ao sincronizar com o Asaas",
    };
  }
}
