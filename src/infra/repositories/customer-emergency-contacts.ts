import type { Prisma } from "@prisma/client";
import type { EmergencyContact } from "@/core/customers/customer.entity";

/**
 * Persistence mapping of `Customer.emergencyContacts` (JSON list), kept free of
 * env/cipher imports so it is unit-testable.
 *
 * The list is the ONLY source. The old flat columns (`emergencyContactName`/
 * `Relation`/`Phone`/`Email`) were copied into the list by the migration
 * 20261116190000_customer_emergency_contacts and are no longer read or written
 * (deprecated, drop later). The API still ACCEPTS the old flat fields in the
 * request body as a one-contact list (`customer-write.ts`) — that is input only.
 */
export function emergencyContactsFromJson(json: Prisma.JsonValue): EmergencyContact[] {
  if (!Array.isArray(json)) return [];
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);
  return json.flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const c = item as Record<string, unknown>;
    const contact = { name: text(c.name), relation: text(c.relation), phone: text(c.phone), email: text(c.email) };
    return contact.name || contact.relation || contact.phone || contact.email ? [contact] : [];
  });
}

/** Write shape: just the list (no mirror into the deprecated flat columns). */
export function emergencyContactsWrite(contacts: readonly EmergencyContact[]) {
  return {
    emergencyContacts: contacts.map((c) => ({ ...c })) as Prisma.InputJsonValue,
  };
}
