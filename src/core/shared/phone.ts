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
