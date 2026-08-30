import {
  Prisma,
  type PrismaClient,
  type Customer as CustomerRow,
} from "@prisma/client";
import { ConflictError } from "@/core/shared/errors";
import { fieldCipher } from "@/infra/crypto/field-cipher";
import { paginate, type Page } from "@/core/shared/pagination";
import type { Customer } from "@/core/customers/customer.entity";
import type {
  CreateCustomerData,
  CustomerCredentials,
  CustomerRepository,
  ListCustomersFilter,
} from "@/core/customers/customer.repository";

// Maps a unique-constraint target to a friendly Portuguese field name.
const UNIQUE_FIELD_LABELS: Record<string, string> = {
  email: "e-mail",
  document: "CPF",
};

function toEntity(row: CustomerRow): Customer {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    document: row.document,
    nationality: row.nationality,
    maritalStatus: row.maritalStatus,
    profession: row.profession,
    // Encrypted at rest (see field-cipher) — decrypt on the way out.
    rg: fieldCipher.decrypt(row.rg),
    driverLicense: fieldCipher.decrypt(row.driverLicense),
    driverLicenseIssuedAt: row.driverLicenseIssuedAt,
    driverLicenseValidUntil: row.driverLicenseValidUntil,
    addressLine: row.addressLine,
    addressNumber: row.addressNumber,
    neighborhood: row.neighborhood,
    complement: row.complement,
    city: row.city,
    state: row.state,
    zip: row.zip,
    asaasCustomerId: row.asaasCustomerId,
    lastLoginAt: row.lastLoginAt,
    excludeFromMetrics: row.excludeFromMetrics,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** Encrypt the PII columns before they hit the DB (idempotent — see cipher). */
function encryptPii<T extends { rg?: string | null; driverLicense?: string | null }>(
  data: T,
): T {
  return {
    ...data,
    ...(data.rg !== undefined ? { rg: fieldCipher.encrypt(data.rg) } : {}),
    ...(data.driverLicense !== undefined
      ? { driverLicense: fieldCipher.encrypt(data.driverLicense) }
      : {}),
  };
}

function conflictFieldLabel(target: unknown): string {
  const field = Array.isArray(target) ? String(target[0]) : String(target);
  return UNIQUE_FIELD_LABELS[field] ?? field;
}

export class PrismaCustomerRepository implements CustomerRepository {
  constructor(private readonly db: PrismaClient) {}

  async create(data: CreateCustomerData): Promise<Customer> {
    try {
      const row = await this.db.customer.create({ data: encryptPii(data) });
      return toEntity(row);
    } catch (error) {
      throw this.mapWriteError(error);
    }
  }

  async findById(id: string): Promise<Customer | null> {
    const row = await this.db.customer.findUnique({ where: { id } });
    return row ? toEntity(row) : null;
  }

  async findByIds(ids: string[]): Promise<Customer[]> {
    if (ids.length === 0) return [];
    const rows = await this.db.customer.findMany({ where: { id: { in: ids } } });
    return rows.map(toEntity);
  }

  async findByDocument(document: string): Promise<Customer | null> {
    const row = await this.db.customer.findUnique({ where: { document } });
    return row ? toEntity(row) : null;
  }

  async findByDocuments(documents: string[]): Promise<Customer[]> {
    const wanted = new Set(documents.map((d) => d.replace(/\D/g, "")));
    if (wanted.size === 0) return [];
    // Documents are stored masked; match on the digit form. Customer volume for
    // a locadora is modest, so scanning and filtering in memory is fine.
    const rows = await this.db.customer.findMany();
    return rows
      .filter((r) => wanted.has(r.document.replace(/\D/g, "")))
      .map(toEntity);
  }

  async findCredentialsByIdentifier(
    identifier: string,
  ): Promise<CustomerCredentials | null> {
    const select = {
      id: true,
      name: true,
      email: true,
      document: true,
      passwordHash: true,
    } as const;

    // E-mail (unique) is an exact lookup.
    if (identifier.includes("@")) {
      return this.db.customer.findUnique({
        where: { email: identifier.trim().toLowerCase() },
        select,
      });
    }

    // Otherwise treat it as a CPF. Stored masked, so match on the digit form.
    const digits = identifier.replace(/\D/g, "");
    if (digits.length !== 11) return null;
    const rows = await this.db.customer.findMany({ select });
    return rows.find((r) => r.document.replace(/\D/g, "") === digits) ?? null;
  }

  async getPasswordHash(id: string): Promise<string | null> {
    const row = await this.db.customer.findUnique({
      where: { id },
      select: { passwordHash: true },
    });
    return row?.passwordHash ?? null;
  }

  async updatePasswordHash(id: string, passwordHash: string): Promise<void> {
    await this.db.customer.update({ where: { id }, data: { passwordHash } });
  }

  async recordLogin(id: string): Promise<void> {
    await this.db.customer.update({
      where: { id },
      data: { lastLoginAt: new Date() },
    });
  }

  async touchLastSeen(id: string): Promise<void> {
    // Throttled: writes at most once per 5 minutes of activity.
    const threshold = new Date(Date.now() - 5 * 60 * 1000);
    await this.db.customer.updateMany({
      where: {
        id,
        OR: [{ lastLoginAt: null }, { lastLoginAt: { lt: threshold } }],
      },
      data: { lastLoginAt: new Date() },
    });
  }

  async list(filter: ListCustomersFilter): Promise<Page<Customer>> {
    const where: Prisma.CustomerWhereInput = filter.search
      ? {
          OR: [
            { name: { contains: filter.search, mode: "insensitive" } },
            { email: { contains: filter.search, mode: "insensitive" } },
            { document: { contains: filter.search, mode: "insensitive" } },
            { phone: { contains: filter.search, mode: "insensitive" } },
          ],
        }
      : {};

    const [rows, total] = await Promise.all([
      this.db.customer.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (filter.page - 1) * filter.pageSize,
        take: filter.pageSize,
      }),
      this.db.customer.count({ where }),
    ]);

    return paginate(rows.map(toEntity), total, filter);
  }

  async update(id: string, data: CreateCustomerData): Promise<Customer> {
    try {
      const row = await this.db.customer.update({
        where: { id },
        data: encryptPii(data),
      });
      return toEntity(row);
    } catch (error) {
      throw this.mapWriteError(error);
    }
  }

  async updateCnh(
    id: string,
    data: {
      driverLicense: string;
      driverLicenseIssuedAt: Date;
      driverLicenseValidUntil: Date;
    },
  ): Promise<Customer> {
    const row = await this.db.customer.update({
      where: { id },
      data: encryptPii(data),
    });
    return toEntity(row);
  }

  async setExcludeFromMetrics(id: string, value: boolean): Promise<void> {
    await this.db.customer.update({
      where: { id },
      data: { excludeFromMetrics: value },
    });
  }

  async setAsaasCustomerId(id: string, asaasCustomerId: string): Promise<void> {
    try {
      await this.db.customer.update({
        where: { id },
        data: { asaasCustomerId },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new ConflictError(
          "Esse cliente do Asaas já está vinculado a outro cliente",
        );
      }
      throw error;
    }
  }

  async delete(id: string): Promise<void> {
    try {
      await this.db.customer.delete({ where: { id } });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2003"
      ) {
        throw new ConflictError(
          "Não é possível excluir: o cliente possui locações vinculadas",
        );
      }
      throw error;
    }
  }

  private mapWriteError(error: unknown): unknown {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      const field = conflictFieldLabel(error.meta?.target);
      return new ConflictError(`Já existe um cliente com esse(a) ${field}`);
    }
    return error;
  }
}
