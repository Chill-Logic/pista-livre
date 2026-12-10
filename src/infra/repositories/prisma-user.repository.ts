import { Prisma, type PrismaClient, type User as UserRow } from "@prisma/client";
import { ConflictError } from "@/core/shared/errors";
import { canonicalPhone } from "@/core/shared/phone";
import { fieldCipher } from "@/infra/crypto/field-cipher";
import type { User, UserRole } from "@/core/users/user.entity";
import type {
  CreateUserData,
  UpdateUserData,
  UserRepository,
} from "@/core/users/user.repository";
import type { BirthdayPerson } from "@/core/birthdays/birthday.entity";

function toEntity(row: UserRow): User {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role as UserRole,
    cpf: fieldCipher.decrypt(row.cpf),
    phone: row.phone,
    extraPhones: row.extraPhones ?? [],
    birthDate: row.birthDate,
    lastLoginAt: row.lastLoginAt,
    pwaFirstUsedAt: row.pwaFirstUsedAt,
    pwaLastUsedAt: row.pwaLastUsedAt,
    pwaInstalledAt: row.pwaInstalledAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** Encrypt the user's CPF before persisting (idempotent — see cipher). */
function encryptCpf<T extends { cpf?: string | null }>(data: T): T {
  return {
    ...data,
    ...(data.cpf !== undefined ? { cpf: fieldCipher.encrypt(data.cpf) } : {}),
  };
}

function isEmailConflict(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

/** The phone keys a write stores: main first, then the extras (no repeats, no incomplete numbers). */
function phoneRows(userId: string, phone: string | null | undefined, extras: string[]) {
  const rows: { phoneKey: string; userId: string; isMain: boolean }[] = [];
  const main = canonicalPhone(phone);
  if (main) rows.push({ phoneKey: main, userId, isMain: true });
  for (const p of extras) {
    const key = canonicalPhone(p);
    if (key && !rows.some((r) => r.phoneKey === key)) rows.push({ phoneKey: key, userId, isMain: false });
  }
  return rows;
}

/** The database refused a number already on another user (`user_phones` primary key). */
function phoneConflict(error: unknown): ConflictError | null {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") return null;
  const target = (error.meta as { target?: unknown } | undefined)?.target;
  const fields = Array.isArray(target) ? target.map(String) : [String(target ?? "")];
  if (!fields.some((f) => f.includes("phoneKey") || f.includes("user_phones"))) return null;
  const message = "Este telefone já está no cadastro de outro usuário";
  return new ConflictError(message, { phone: message });
}

export class PrismaUserRepository implements UserRepository {
  constructor(private readonly db: PrismaClient) {}

  async create(data: CreateUserData): Promise<User> {
    try {
      const row = await this.db.$transaction(async (tx) => {
        const user = await tx.user.create({ data: encryptCpf(data) });
        const phones = phoneRows(user.id, data.phone, data.extraPhones ?? []);
        if (phones.length) await tx.userPhone.createMany({ data: phones });
        return user;
      });
      return toEntity(row);
    } catch (error) {
      const phone = phoneConflict(error);
      if (phone) throw phone;
      if (isEmailConflict(error)) {
        const message = `Já existe um usuário com o e-mail ${data.email}`;
        throw new ConflictError(message, { email: message });
      }
      throw error;
    }
  }

  async phoneOwners(keys: string[]): Promise<{ phoneKey: string; userId: string; name: string }[]> {
    if (keys.length === 0) return [];
    const rows = await this.db.userPhone.findMany({
      where: { phoneKey: { in: keys } },
      select: { phoneKey: true, userId: true, user: { select: { name: true } } },
    });
    return rows.map((r) => ({ phoneKey: r.phoneKey, userId: r.userId, name: r.user.name }));
  }

  async findByPhoneKey(key: string): Promise<User | null> {
    const row = await this.db.userPhone.findUnique({ where: { phoneKey: key }, select: { user: true } });
    return row ? toEntity(row.user) : null;
  }

  async findById(id: string): Promise<User | null> {
    const row = await this.db.user.findUnique({ where: { id } });
    return row ? toEntity(row) : null;
  }

  async list(): Promise<User[]> {
    const rows = await this.db.user.findMany({ orderBy: { name: "asc" } });
    return rows.map(toEntity);
  }

  // Raw SQL because Prisma can't filter by month/day of a DateTime — mesma
  // leitura de `birthDate` do repositório de clientes (ver comentário lá).
  async findBirthdays(month: number, day: number): Promise<BirthdayPerson[]> {
    return this.db.$queryRaw<BirthdayPerson[]>`
      SELECT "id", "name", "birthDate"
      FROM "users"
      WHERE "birthDate" IS NOT NULL
        AND EXTRACT(MONTH FROM "birthDate")::int = ${month}
        AND EXTRACT(DAY FROM "birthDate")::int = ${day}
      ORDER BY "name" ASC
    `;
  }

  async update(id: string, data: UpdateUserData): Promise<User> {
    try {
      const row = await this.db.$transaction(async (tx) => {
        const user = await tx.user.update({ where: { id }, data: encryptCpf(data) });
        // The phone keys follow what is stored now (main + extras).
        await tx.userPhone.deleteMany({ where: { userId: id } });
        const phones = phoneRows(id, user.phone, user.extraPhones);
        if (phones.length) await tx.userPhone.createMany({ data: phones });
        return user;
      });
      return toEntity(row);
    } catch (error) {
      const phone = phoneConflict(error);
      if (phone) throw phone;
      if (isEmailConflict(error)) {
        const message = `Já existe um usuário com o e-mail ${data.email}`;
        throw new ConflictError(message, { email: message });
      }
      throw error;
    }
  }

  async getPasswordHash(id: string): Promise<string | null> {
    const row = await this.db.user.findUnique({
      where: { id },
      select: { passwordHash: true },
    });
    return row?.passwordHash ?? null;
  }

  async updatePasswordHash(id: string, passwordHash: string): Promise<void> {
    // A new password revokes every SPA Bearer signed before it.
    await this.db.user.update({
      where: { id },
      data: { passwordHash, tokenVersion: { increment: 1 } },
    });
  }

  async recordLogin(id: string): Promise<void> {
    await this.db.user.update({
      where: { id },
      data: { lastLoginAt: new Date() },
    });
  }

  async touchLastSeen(id: string): Promise<void> {
    // Throttled: only writes if the last-seen is older than 5 minutes, so a
    // burst of requests costs one no-op UPDATE instead of a write each time.
    const threshold = new Date(Date.now() - 5 * 60 * 1000);
    await this.db.user.updateMany({
      where: {
        id,
        OR: [{ lastLoginAt: null }, { lastLoginAt: { lt: threshold } }],
      },
      data: { lastLoginAt: new Date() },
    });
  }

  async delete(id: string): Promise<void> {
    await this.db.user.delete({ where: { id } });
  }

  countAdmins(): Promise<number> {
    return this.db.user.count({ where: { role: "ADMIN" } });
  }
}
