import { Prisma, type PrismaClient, type User as UserRow } from "@prisma/client";
import { ConflictError } from "@/core/shared/errors";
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

export class PrismaUserRepository implements UserRepository {
  constructor(private readonly db: PrismaClient) {}

  async create(data: CreateUserData): Promise<User> {
    try {
      const row = await this.db.user.create({ data: encryptCpf(data) });
      return toEntity(row);
    } catch (error) {
      if (isEmailConflict(error)) {
        const message = `Já existe um usuário com o e-mail ${data.email}`;
        throw new ConflictError(message, { email: message });
      }
      throw error;
    }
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
      const row = await this.db.user.update({
        where: { id },
        data: encryptCpf(data),
      });
      return toEntity(row);
    } catch (error) {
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
}
