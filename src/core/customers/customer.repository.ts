import type { Page, PageQuery } from "../shared/pagination";
import type { Customer } from "./customer.entity";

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
  rg: string | null;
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
}

/** Outbound port for customer persistence. Services never touch Prisma. */
export interface CustomerRepository {
  create(data: CreateCustomerData): Promise<Customer>;
  findById(id: string): Promise<Customer | null>;
  findByIds(ids: string[]): Promise<Customer[]>;
  findByDocument(document: string): Promise<Customer | null>;
  list(filter: ListCustomersFilter): Promise<Page<Customer>>;
  update(id: string, data: CreateCustomerData): Promise<Customer>;
  updateCnh(
    id: string,
    data: {
      driverLicense: string;
      driverLicenseIssuedAt: Date;
      driverLicenseValidUntil: Date;
    },
  ): Promise<Customer>;
  delete(id: string): Promise<void>;
}
