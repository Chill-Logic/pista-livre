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
  rg: string | null;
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
  createdAt: Date;
  updatedAt: Date;
}
