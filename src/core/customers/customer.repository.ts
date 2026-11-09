import type { BirthdayPerson } from "../birthdays/birthday.entity";
import type { Page, PageQuery } from "../shared/pagination";
import type { Customer, CustomerStatus } from "./customer.entity";

// CNH fields are intentionally absent: they are captured during the contract
// flow (see updateCnh), so a plain customer edit never clears them.
export interface CreateCustomerData {
  name: string;
  email: string;
  phone: string;
  document: string;
  nationality: string | null;
  maritalStatus: string | null;
  profession: string | null;
  birthDate: Date | null;
  rg: string | null;
  emergencyContactName: string | null;
  emergencyContactRelation: string | null;
  emergencyContactPhone: string | null;
  emergencyContactEmail: string | null;
  addressLine: string | null;
  addressNumber: string | null;
  neighborhood: string | null;
  complement: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
}

export interface ListCustomersFilter extends PageQuery {
  search?: string;
  testFilter?: "all" | "real" | "test";
  /** "all" (padrão) | "active" (clientes) | "prospect" (só cadastros). */
  statusFilter?: "all" | "active" | "prospect";
  /** "pwa" = used the installed app or clicked "Instalar"; "browser" = neither. */
  appFilter?: "pwa" | "browser";
}

/** Auth material for the customer portal (never leaves the auth layer). */
export interface CustomerCredentials {
  id: string;
  name: string;
  email: string;
  document: string; // CPF, as stored
  passwordHash: string | null; // null = still using the CPF as password
}

/** Outbound port for customer persistence. Services never touch Prisma. */
export interface CustomerRepository {
  create(data: CreateCustomerData): Promise<Customer>;
  findById(id: string): Promise<Customer | null>;
  findByIds(ids: string[]): Promise<Customer[]>;
  findByDocument(document: string): Promise<Customer | null>;
  /** Local customers matching any of the given documents (digit-normalized). */
  findByDocuments(documents: string[]): Promise<Customer[]>;
  /** Look up by e-mail OR CPF (digits) for portal login. */
  findCredentialsByIdentifier(
    identifier: string,
  ): Promise<CustomerCredentials | null>;
  getPasswordHash(id: string): Promise<string | null>;
  updatePasswordHash(id: string, passwordHash: string): Promise<void>;
  recordLogin(id: string): Promise<void>;
  /** Refresh "last seen" on activity, throttled (no-op if updated recently). */
  touchLastSeen(id: string): Promise<void>;
  list(filter: ListCustomersFilter): Promise<Page<Customer>>;
  /** Customers whose birth date falls on this calendar day (1-12 / 1-31). */
  findBirthdays(month: number, day: number): Promise<BirthdayPerson[]>;
  update(id: string, data: CreateCustomerData): Promise<Customer>;
  updateCnh(
    id: string,
    data: {
      driverLicense: string;
      driverLicenseIssuedAt: Date;
      driverLicenseValidUntil: Date;
    },
  ): Promise<Customer>;
  /** Link this customer to its Asaas payment identity (unique per customer). */
  setAsaasCustomerId(id: string, asaasCustomerId: string): Promise<void>;
  /** Toggle whether this customer's charges count in delinquency metrics. */
  setExcludeFromMetrics(id: string, value: boolean): Promise<void>;
  setTest(id: string, value: boolean): Promise<void>;
  setStatus(id: string, status: CustomerStatus): Promise<void>;
  delete(id: string): Promise<void>;
}
