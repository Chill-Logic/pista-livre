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
  "addressLine",
  "addressNumber",
  "neighborhood",
  "complement",
  "city",
  "state",
  "zip",
] as const;

const CONTACT_FIELDS = ["name", "relation", "phone", "email"] as const;
const LEGACY_CONTACT = {
  name: "emergencyContactName",
  relation: "emergencyContactRelation",
  phone: "emergencyContactPhone",
  email: "emergencyContactEmail",
} as const;

/**
 * `emergencyContacts` [{name, relation, phone, email}] — the list replaces what
 * is saved, like every other field of the form. A client that still sends the
 * old flat fields (`emergencyContact*`, a webapp tab opened before the deploy)
 * becomes a one-contact list instead of wiping the contacts.
 */
function readEmergencyContacts(body: Record<string, unknown>) {
  const text = (v: unknown) => (v == null ? "" : String(v));
  if (Array.isArray(body.emergencyContacts)) {
    return body.emergencyContacts.map((item) => {
      const c = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
      return Object.fromEntries(CONTACT_FIELDS.map((k) => [k, text(c[k])]));
    });
  }
  const legacy = Object.fromEntries(
    CONTACT_FIELDS.map((k) => [k, text(body[LEGACY_CONTACT[k]])]),
  );
  return Object.values(legacy).some(Boolean) ? [legacy] : [];
}

/**
 * JSON body → the same input the gestão form builds: every field as a string
 * (missing = ""), nationality fixed (see DEFAULT_NATIONALITY). Validation is the
 * core schema's, so messages and rules match the gestão exactly.
 */
export function readCustomerBody(body: Record<string, unknown>): CreateCustomerInput {
  const input: Record<string, unknown> = { nationality: DEFAULT_NATIONALITY };
  for (const key of TEXT_FIELDS) {
    const v = body[key];
    input[key] = v == null ? "" : String(v);
  }
  input.emergencyContacts = readEmergencyContacts(body);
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
