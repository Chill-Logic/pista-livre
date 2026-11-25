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
 * The same Brazilian number however it came: with or without +55, formatted or
 * not, and with or without the mobile 9th digit (WhatsApp still identifies some
 * older mobiles without it: "552193710218" is "(21) 99371-0218").
 */
export function samePhone(a: string, b: string): boolean {
  const key = (value: string) => {
    const d = phoneDigits(value);
    // 10 digits whose number starts with 6–9 is a mobile missing its 9.
    return d.length === 10 && /[6-9]/.test(d[2]) ? `${d.slice(0, 2)}9${d.slice(2)}` : d;
  };
  const x = key(a);
  return x.length >= 10 && x === key(b);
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
