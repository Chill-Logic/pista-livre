/**
 * Ciclo de vida do cadastro. A linha em `Customer` afirma "esta pessoa está
 * cadastrada", NÃO "é cliente" — o contrato precisa dos dados dela (qualificação
 * das partes) antes de existir assinatura. Quem afirma o status comercial é
 * este campo: só ACTIVE é cliente, e isso só acontece na assinatura (ou quando
 * uma locação dele fica ativa, caso de locação retroativa sem contrato aqui).
 */
export const CUSTOMER_STATUSES = ["PROSPECT", "ACTIVE"] as const;
export type CustomerStatus = (typeof CUSTOMER_STATUSES)[number];

/** Page size for the customers list (infinite scroll). */
export const CUSTOMERS_PAGE_SIZE = 12;

/** Marital status options (stored as the displayed PT label). */
export const MARITAL_STATUSES = [
  "Solteiro(a)",
  "Casado(a)",
  "União estável",
  "Divorciado(a)",
  "Separado(a)",
  "Viúvo(a)",
] as const;

/** Nationality is assumed for now; the column stays for later flexibility. */
export const DEFAULT_NATIONALITY = "Brasileiro(a)";

/**
 * Um contato de emergência / secundário — 3ª pessoa (mãe, cônjuge, amigo).
 * Tudo opcional, mas o contato existe só com algum dado. O e-mail recebe cópia
 * das cobranças no Asaas e o telefone/e-mail viram candidatos a signatário.
 */
export interface EmergencyContact {
  name: string | null;
  relation: string | null;
  phone: string | null;
  email: string | null;
}

/** Quantos contatos de emergência um cliente pode ter (lista curta de propósito). */
export const MAX_EMERGENCY_CONTACTS = 5;

/** Os e-mails dos contatos, sem repetir (cópia das cobranças no Asaas). */
export function emergencyContactEmails(contacts: readonly EmergencyContact[]): string[] {
  const out: string[] = [];
  for (const c of contacts) {
    const email = c.email?.trim().toLowerCase();
    if (email && !out.includes(email)) out.push(email);
  }
  return out;
}

/**
 * Whether the customer has a usable CNH on file (number + dates, not expired).
 * A contract can only be generated when this is true — reused across contracts,
 * re-captured only when expired.
 */
export function isCnhValid(c: {
  driverLicense: string | null;
  driverLicenseIssuedAt: Date | null;
  driverLicenseValidUntil: Date | null;
}): boolean {
  if (!c.driverLicense || !c.driverLicenseIssuedAt || !c.driverLicenseValidUntil)
    return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return new Date(c.driverLicenseValidUntil) >= today;
}

/**
 * Age in whole years from a birth date. Computed in UTC because birth dates are
 * calendar dates (see formatCalendarDate) — using local time could shift a day.
 */
export function customerAge(birthDate: Date, reference = new Date()): number {
  const birth = new Date(birthDate);
  let age = reference.getUTCFullYear() - birth.getUTCFullYear();
  const monthDiff = reference.getUTCMonth() - birth.getUTCMonth();
  if (monthDiff < 0 || (monthDiff === 0 && reference.getUTCDate() < birth.getUTCDate())) {
    age -= 1;
  }
  return age;
}

/** Framework-agnostic customer. Dates are `Date`, optional fields are nullable. */
export interface Customer {
  id: string;
  name: string;
  email: string;
  phone: string;
  /** CPF, masked as typed (000.000.000-00). */
  document: string;
  nationality: string | null;
  maritalStatus: string | null;
  profession: string | null;
  /** Birth date (calendar date — format in UTC). null = not collected. */
  birthDate: Date | null;
  rg: string | null;
  /** Contatos de emergência / secundários (3ª pessoa), na ordem cadastrada. */
  emergencyContacts: EmergencyContact[];
  /** CNH number. */
  driverLicense: string | null;
  driverLicenseIssuedAt: Date | null;
  driverLicenseValidUntil: Date | null;
  addressLine: string | null;
  addressNumber: string | null;
  neighborhood: string | null;
  complement: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  /** Asaas customer id (payment identity). null = not linked yet. */
  asaasCustomerId: string | null;
  /** Last customer-portal login (null = never accessed). */
  lastLoginAt: Date | null;
  /** PWA: first/last use of the installed app; "Instalar" clicked in the invite. */
  pwaFirstUsedAt: Date | null;
  pwaLastUsedAt: Date | null;
  pwaInstalledAt: Date | null;
  /** When true, this customer's charges are ignored in delinquency metrics. */
  excludeFromMetrics: boolean;
  /** Test customer (hidden by default in the list; visibility, not metrics). */
  isTest: boolean;
  /** Came from a suspect lead through the site (see infra/crm/suspicion-sweep). */
  suspectAt?: Date | null;
  /** PROSPECT = cadastro; ACTIVE = assinou (ver CUSTOMER_STATUSES). */
  status: CustomerStatus;
  createdAt: Date;
  updatedAt: Date;
}
