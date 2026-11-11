import { isValidCpf, onlyDigits } from "../shared/cpf";

/** What the document is (the model says; the prefill trusts only the fields). */
export const CUSTOMER_DOCUMENT_KINDS = ["cnh", "rg", "comprovante", "outro"] as const;
export type CustomerDocumentKind = (typeof CUSTOMER_DOCUMENT_KINDS)[number];

/** The printed fields, as the model copied them ("" = absent or unreadable). Dates AAAA-MM-DD. */
export interface CustomerDocumentReading {
  isPersonalDocument: boolean;
  kind: CustomerDocumentKind;
  name: string;
  cpf: string;
  rg: string;
  birthDate: string;
  driverLicense: string;
  driverLicenseIssuedAt: string;
  driverLicenseValidUntil: string;
  zip: string;
  addressLine: string;
  addressNumber: string;
  complement: string;
  neighborhood: string;
  city: string;
  state: string;
}

export interface CustomerDocumentPrefill {
  kind: CustomerDocumentKind;
  /** Only what was read AND checks out (CPF valid, real dates…): the form fills these. */
  fields: {
    name?: string;
    document?: string;
    rg?: string;
    birthDate?: string;
    zip?: string;
    addressLine?: string;
    addressNumber?: string;
    complement?: string;
    neighborhood?: string;
    city?: string;
    state?: string;
  };
  /** A CNH with number and both dates: saved on the customer with the form. */
  license: { number: string; issuedAt: string; validUntil: string } | null;
  /** What deserves a look, in Portuguese. */
  review: string[];
}

const clean = (value: string | undefined) => (value ?? "").replace(/\s+/g, " ").trim();

/** A real calendar day, AAAA-MM-DD (or null). */
function isoDay(value: string): string | null {
  const v = clean(value);
  const br = v.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const iso = br ? `${br[3]}-${br[2]}-${br[1]}` : v;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const date = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso ? null : iso;
}

const brDay = (iso: string) => iso.split("-").reverse().join("/");

/**
 * Turns what the model copied into what the form may trust: a CPF only when
 * its digits check out, dates only when they exist, the UF in two letters,
 * the CEP with eight digits. The rest is dropped and listed to review.
 * `today` is the calendar day (AAAA-MM-DD) to judge the CNH's validity.
 */
export function toCustomerPrefill(reading: CustomerDocumentReading, today: string): CustomerDocumentPrefill {
  const review: string[] = [];
  const fields: CustomerDocumentPrefill["fields"] = {};
  if (!reading.isPersonalDocument) {
    return {
      kind: "outro",
      fields,
      license: null,
      review: ["Não parece um documento pessoal (CNH, RG ou comprovante de residência), ou está ilegível."],
    };
  }

  const name = clean(reading.name);
  if (name) fields.name = name.slice(0, 120);

  const cpf = onlyDigits(reading.cpf);
  if (cpf) {
    if (isValidCpf(cpf)) fields.document = cpf;
    else review.push("O CPF lido não confere (dígito verificador): digite à mão.");
  } else if (reading.kind === "cnh" || reading.kind === "rg") {
    review.push("CPF não encontrado no documento: digite à mão.");
  }

  const rg = clean(reading.rg);
  if (rg) fields.rg = rg.slice(0, 40);

  if (clean(reading.birthDate)) {
    const birth = isoDay(reading.birthDate);
    if (birth && birth < today && birth >= "1900-01-01") fields.birthDate = birth;
    else review.push("A data de nascimento lida não é válida: confira.");
  }

  const zip = onlyDigits(reading.zip);
  if (zip.length === 8) fields.zip = `${zip.slice(0, 5)}-${zip.slice(5)}`;
  else if (zip) review.push("O CEP lido está incompleto: confira.");
  const text = (value: string, max: number) => clean(value).slice(0, max) || undefined;
  const address = {
    addressLine: text(reading.addressLine, 200),
    addressNumber: text(reading.addressNumber, 20),
    complement: text(reading.complement, 120),
    neighborhood: text(reading.neighborhood, 120),
    city: text(reading.city, 80),
  };
  for (const [key, value] of Object.entries(address)) {
    if (value) fields[key as keyof typeof address] = value;
  }
  const state = clean(reading.state).toUpperCase();
  if (/^[A-Z]{2}$/.test(state)) fields.state = state;
  else if (state) review.push("A UF lida não tem duas letras: confira.");

  let license: CustomerDocumentPrefill["license"] = null;
  const number = onlyDigits(reading.driverLicense);
  if (reading.kind === "cnh" || number) {
    const issuedAt = isoDay(reading.driverLicenseIssuedAt);
    const validUntil = isoDay(reading.driverLicenseValidUntil);
    if (number && issuedAt && validUntil) {
      license = { number, issuedAt, validUntil };
      if (validUntil < today) review.push(`A CNH venceu em ${brDay(validUntil)}: o contrato só sai com CNH válida.`);
    } else {
      review.push("Número, emissão ou validade da CNH não foram lidos: informe no contrato.");
    }
  }

  if (reading.kind === "comprovante" && !fields.addressLine) {
    review.push("O endereço do comprovante não foi lido: digite à mão.");
  }
  return { kind: reading.kind, fields, license, review };
}
