import { canonicalPhone } from "@/core/shared/phone";
import { customerPhoneWhere } from "@/infra/db/phone-search";
import {
  Prisma,
  type PrismaClient,
  type Customer as CustomerRow,
} from "@prisma/client";
import { ConflictError } from "@/core/shared/errors";
import { fieldCipher } from "@/infra/crypto/field-cipher";
import { onlyDigits } from "@/core/shared/cpf";
import { paginate, type Page } from "@/core/shared/pagination";
import type { BirthdayPerson } from "@/core/birthdays/birthday.entity";
import type { Customer, CustomerStatus, EmergencyContact } from "@/core/customers/customer.entity";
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
  documentHash: "CPF", // unique moved to the blind index
};

function toEntity(row: CustomerRow): Customer {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    document: fieldCipher.decrypt(row.document),
    nationality: row.nationality,
    maritalStatus: row.maritalStatus,
    profession: row.profession,
    birthDate: row.birthDate,
    // Encrypted at rest (see field-cipher) — decrypt on the way out.
    rg: fieldCipher.decrypt(row.rg),
    // Contatos de emergência são de 3ª pessoa, mas da mesma classe de
    // name/email/phone — ficam plaintext, como eles.
    emergencyContacts: emergencyContactsOf(row),
    driverLicense: fieldCipher.decrypt(row.driverLicense),
    driverLicenseIssuedAt: row.driverLicenseIssuedAt,
    driverLicenseValidUntil: row.driverLicenseValidUntil,
    addressLine: fieldCipher.decrypt(row.addressLine),
    addressNumber: fieldCipher.decrypt(row.addressNumber),
    neighborhood: fieldCipher.decrypt(row.neighborhood),
    complement: fieldCipher.decrypt(row.complement),
    city: fieldCipher.decrypt(row.city),
    state: fieldCipher.decrypt(row.state),
    zip: fieldCipher.decrypt(row.zip),
    asaasCustomerId: row.asaasCustomerId,
    lastLoginAt: row.lastLoginAt,
    pwaFirstUsedAt: row.pwaFirstUsedAt,
    pwaLastUsedAt: row.pwaLastUsedAt,
    pwaInstalledAt: row.pwaInstalledAt,
    excludeFromMetrics: row.excludeFromMetrics,
    isTest: row.isTest,
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * Customer PII columns encrypted at rest (besides `document`, which also carries
 * a blind index). All are display/Asaas-only — NONE is used in WHERE/search/
 * orderBy — so encrypting them costs nothing functionally. Shared with the
 * backfill script so both sides stay in sync.
 */
export const CUSTOMER_PII_FIELDS = [
  "rg",
  "driverLicense",
  "addressLine",
  "addressNumber",
  "neighborhood",
  "complement",
  "city",
  "state",
  "zip",
] as const;

/** Encrypt the PII columns present on `data` (idempotent — see cipher). */
function encryptPii<T extends Record<string, unknown>>(data: T): T {
  const out: Record<string, unknown> = { ...data };
  for (const field of CUSTOMER_PII_FIELDS) {
    if (data[field] !== undefined) {
      out[field] = fieldCipher.encrypt(data[field] as string | null);
    }
  }
  return out as T;
}

/**
 * Full write mapping for create/update: encrypt the document (CPF) and set its
 * blind index for uniqueness/lookup, plus the other PII columns.
 */
/** A lista guardada (JSON) como o domínio a vê; linha antiga sem lista lê o legado. */
function emergencyContactsOf(row: {
  emergencyContacts: Prisma.JsonValue;
  emergencyContactName: string | null;
  emergencyContactRelation: string | null;
  emergencyContactPhone: string | null;
  emergencyContactEmail: string | null;
}): EmergencyContact[] {
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);
  if (Array.isArray(row.emergencyContacts) && row.emergencyContacts.length) {
    return row.emergencyContacts.flatMap((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return [];
      const c = item as Record<string, unknown>;
      const contact = { name: text(c.name), relation: text(c.relation), phone: text(c.phone), email: text(c.email) };
      return contact.name || contact.relation || contact.phone || contact.email ? [contact] : [];
    });
  }
  const legacy = {
    name: row.emergencyContactName,
    relation: row.emergencyContactRelation,
    phone: row.emergencyContactPhone,
    email: row.emergencyContactEmail,
  };
  return legacy.name || legacy.relation || legacy.phone || legacy.email ? [legacy] : [];
}

/** A lista + o espelho do 1º contato nas colunas legadas (rollback lê o mesmo). */
function emergencyContactsWrite(contacts: EmergencyContact[]) {
  const first = contacts[0];
  return {
    emergencyContacts: contacts.map((c) => ({ ...c })) as Prisma.InputJsonValue,
    emergencyContactName: first?.name ?? null,
    emergencyContactRelation: first?.relation ?? null,
    emergencyContactPhone: first?.phone ?? null,
    emergencyContactEmail: first?.email ?? null,
  };
}

function encryptCustomerWrite<T extends { document: string; phone: string; emergencyContacts: EmergencyContact[] }>(data: T) {
  return {
    ...encryptPii(data),
    // The canonical key searches and the WhatsApp lookups match on.
    phoneKey: canonicalPhone(data.phone),
    ...emergencyContactsWrite(data.emergencyContacts),
    document: fieldCipher.encrypt(data.document),
    documentHash: fieldCipher.blindIndex(onlyDigits(data.document)),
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
      const row = await this.db.customer.create({
        data: encryptCustomerWrite(data),
      });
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
    // Look up by the blind index (the document column is encrypted).
    const row = await this.db.customer.findUnique({
      where: { documentHash: fieldCipher.blindIndex(onlyDigits(document)) },
    });
    return row ? toEntity(row) : null;
  }

  async findByDocuments(documents: string[]): Promise<Customer[]> {
    const wanted = new Set(documents.map((d) => onlyDigits(d)));
    if (wanted.size === 0) return [];
    // Documents are encrypted; decrypt and match on the digit form. Customer
    // volume for a locadora is modest, so scanning in memory is fine (and this
    // stays correct even for rows whose blind index isn't backfilled yet).
    const rows = await this.db.customer.findMany();
    return rows
      .filter((r) => wanted.has(onlyDigits(fieldCipher.decrypt(r.document))))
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

    // E-mail (unique) is an exact lookup. The document is encrypted — decrypt it
    // before returning, since login compares against the CPF in the clear.
    if (identifier.includes("@")) {
      const row = await this.db.customer.findUnique({
        where: { email: identifier.trim().toLowerCase() },
        select,
      });
      return row ? { ...row, document: fieldCipher.decrypt(row.document) } : null;
    }

    // Otherwise treat it as a CPF. Documents are encrypted; decrypt and match on
    // the digit form (works even before the blind index is backfilled).
    const digits = onlyDigits(identifier);
    if (digits.length !== 11) return null;
    const rows = await this.db.customer.findMany({ select });
    const found = rows.find(
      (r) => onlyDigits(fieldCipher.decrypt(r.document)) === digits,
    );
    return found
      ? { ...found, document: fieldCipher.decrypt(found.document) }
      : null;
  }

  async getPasswordHash(id: string): Promise<string | null> {
    const row = await this.db.customer.findUnique({
      where: { id },
      select: { passwordHash: true },
    });
    return row?.passwordHash ?? null;
  }

  async updatePasswordHash(id: string, passwordHash: string): Promise<void> {
    // A new password revokes every SPA Bearer signed before it.
    await this.db.customer.update({
      where: { id },
      data: { passwordHash, tokenVersion: { increment: 1 } },
    });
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
    // The document is encrypted, so it can't be searched with `contains`. When
    // the term is a full CPF (11 digits) we match its blind index exactly;
    // partial-CPF search is dropped (name/email/phone still search normally).
    const searchDigits = filter.search ? onlyDigits(filter.search) : "";
    const searchWhere: Prisma.CustomerWhereInput = filter.search
      ? {
          OR: [
            { name: { contains: filter.search, mode: "insensitive" } },
            { email: { contains: filter.search, mode: "insensitive" } },
            { phone: { contains: filter.search, mode: "insensitive" } },
            ...customerPhoneWhere(filter.search),
            ...(searchDigits.length === 11
              ? [{ documentHash: fieldCipher.blindIndex(searchDigits) }]
              : []),
          ],
        }
      : {};
    // Reais (padrão) esconde teste; Teste mostra só eles; Todos, ambos.
    const testWhere: Prisma.CustomerWhereInput =
      filter.testFilter === "test"
        ? { isTest: true }
        : filter.testFilter === "all"
          ? {}
          : { isTest: false };
    // Cadastro x cliente: por padrão a lista mostra os dois (o cadastro recém
    // criado tem que aparecer pra quem vai tocar o negócio); o badge diz qual é.
    const statusWhere: Prisma.CustomerWhereInput =
      filter.statusFilter === "active"
        ? { status: "ACTIVE" }
        : filter.statusFilter === "prospect"
          ? { status: "PROSPECT" }
          : {};
    // App: inside AND, so its OR doesn't clash with the search's OR.
    const appWhere: Prisma.CustomerWhereInput =
      filter.appFilter === "pwa"
        ? {
            AND: [
              {
                OR: [
                  { pwaFirstUsedAt: { not: null } },
                  { pwaInstalledAt: { not: null } },
                ],
              },
            ],
          }
        : filter.appFilter === "browser"
          ? { AND: [{ pwaFirstUsedAt: null, pwaInstalledAt: null }] }
          : {};
    const where: Prisma.CustomerWhereInput = {
      ...searchWhere,
      ...testWhere,
      ...statusWhere,
      ...appWhere,
    };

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

  // Raw SQL because Prisma can't filter by month/day of a DateTime. `birthDate`
  // is a calendar date stored at midnight UTC in a `timestamp` column, so the
  // extracted parts ARE the UTC parts — no timezone conversion here (the caller
  // already resolved "today" in Brasília). Test customers stay out of the feed,
  // and so does anyone without an ACTIVE rental (owner's call, 2026-11-20: a
  // customer who isn't renting now gives the team no follow-up).
  async findBirthdays(month: number, day: number): Promise<BirthdayPerson[]> {
    return this.db.$queryRaw<BirthdayPerson[]>`
      SELECT c."id", c."name", c."birthDate"
      FROM "customers" c
      WHERE c."birthDate" IS NOT NULL
        AND c."isTest" = false
        AND EXTRACT(MONTH FROM c."birthDate")::int = ${month}
        AND EXTRACT(DAY FROM c."birthDate")::int = ${day}
        AND EXISTS (
          SELECT 1 FROM "rentals" r
          WHERE r."customerId" = c."id" AND r."status" = 'ACTIVE'
        )
      ORDER BY c."name" ASC
    `;
  }

  async update(id: string, data: CreateCustomerData): Promise<Customer> {
    try {
      const row = await this.db.customer.update({
        where: { id },
        data: encryptCustomerWrite(data),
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

  async setStatus(id: string, status: CustomerStatus): Promise<void> {
    await this.db.customer.update({ where: { id }, data: { status } });
  }

  async setTest(id: string, value: boolean): Promise<void> {
    await this.db.customer.update({
      where: { id },
      data: { isTest: value },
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
      const target = error.meta?.target;
      const raw = Array.isArray(target) ? String(target[0]) : String(target);
      const message = `Já existe um cliente com esse(a) ${conflictFieldLabel(target)}`;
      // `details` names the form field that collided (documentHash → document).
      const field = raw === "documentHash" ? "document" : raw;
      return new ConflictError(message, { [field]: message });
    }
    return error;
  }
}
