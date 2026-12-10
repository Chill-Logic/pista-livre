import type { Prisma } from "@prisma/client";
import { canonicalPhone } from "@/core/shared/phone";

/**
 * How a typed phone finds a customer: by the canonical key (`phoneKey`), never
 * by the display text ("(21) 98765-4321" is stored with mask and spaces, so
 * "21987654321" never matched it). A full number matches exactly; a piece of
 * one (4+ digits, e.g. "98765-4321") matches inside the key.
 */
export function customerPhoneWhere(text: string): Prisma.CustomerWhereInput[] {
  const key = canonicalPhone(text);
  if (key) return [{ phoneKey: key }];
  const digits = (text ?? "").replace(/\D/g, "");
  return digits.length >= 4 ? [{ phoneKey: { contains: digits } }] : [];
}
