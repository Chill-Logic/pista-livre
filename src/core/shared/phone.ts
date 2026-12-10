/**
 * Brazilian phone as typed: with or without the country code. "+55 21
 * 98765-4321", "5521987654321" and "(21) 98765-4321" are the same number —
 * whoever types the DDI must not end with "(55) 21987-4321" (DDD 55 + a
 * number that can't exist, the LOC-C59FGOHL case).
 */
export function phoneDigits(value: string): string {
  let d = (value ?? "").replace(/\D/g, "");
  if (d.length >= 12 && d.startsWith("55")) d = d.slice(2);
  return d;
}

/**
 * Valid when it can exist: 10 digits = landline (number starts with 2–5),
 * 11 digits = mobile (number starts with 9). DDD never starts with 0.
 */
export function isValidBrPhone(value: string): boolean {
  const d = phoneDigits(value);
  if (!/^[1-9][0-9]/.test(d)) return false;
  if (d.length === 10) return /^[2-5]$/.test(d[2]);
  if (d.length === 11) return d[2] === "9";
  return false;
}

/** "(21) 98765-4321" / "(21) 3456-7890" — how the phone is stored and shown. */
export function formatBrPhone(value: string): string {
  const d = phoneDigits(value);
  if (d.length < 10) return value.trim();
  const ddd = d.slice(0, 2);
  const rest = d.slice(2);
  const cut = rest.length === 9 ? 5 : 4;
  return `(${ddd}) ${rest.slice(0, cut)}-${rest.slice(cut)}`;
}

/**
 * The canonical key of a Brazilian number, the one stored and searched
 * (`Customer.phoneKey`, `user_phones.phoneKey`): only digits, with the DDI 55
 * and the mobile 9th digit — "(21) 98765-4321", "+55 21 98765-4321" and the
 * old WhatsApp id "552187654321" all become "5521987654321". Null when it
 * can't be a full number (fewer than 10 digits after the DDI).
 */
export function canonicalPhone(value: string | null | undefined): string | null {
  const d = phoneDigits(value ?? "");
  if (d.length !== 10 && d.length !== 11) return null;
  // 10 digits whose number starts with 6–9 is a mobile missing its 9.
  const full = d.length === 10 && /[6-9]/.test(d[2]) ? `${d.slice(0, 2)}9${d.slice(2)}` : d;
  return `55${full}`;
}

/** The same Brazilian number however it came (compared by `canonicalPhone`). */
export function samePhone(a: string, b: string): boolean {
  const x = canonicalPhone(a);
  return x !== null && x === canonicalPhone(b);
}

/** Every canonical key of the person (main + extra), no repeats. */
export function phoneKeysOf(owner: PhoneOwner): string[] {
  return [...new Set(phonesOf(owner).map(canonicalPhone).filter((k): k is string => !!k))];
}

/** Someone with a main phone and, maybe, other numbers of their own. */
export interface PhoneOwner {
  phone: string | null;
  extraPhones?: string[] | null;
}

/** Every number of the person: the main one first, then the extra ones. */
export function phonesOf(owner: PhoneOwner): string[] {
  return [owner.phone, ...(owner.extraPhones ?? [])].filter((p): p is string => !!p);
}

/** True when this number is one of the person's (main or extra). */
export function ownsPhone(owner: PhoneOwner, phone: string): boolean {
  return phonesOf(owner).some((p) => samePhone(p, phone));
}
