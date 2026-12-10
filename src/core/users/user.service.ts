import { ConflictError, NotFoundError, ValidationError } from "../shared/errors";
import { canonicalPhone, formatBrPhone, samePhone } from "../shared/phone";
import type { PasswordHasher } from "../ports/password-hasher.port";
import {
  createUserSchema,
  updatePasswordSchema,
  updateUserSchema,
  type CreateUserInput,
  type UpdatePasswordInput,
  type UpdateUserInput,
} from "./user.dto";
import type { User } from "./user.entity";
import type { UserRepository } from "./user.repository";

/** User management use cases. Password hashing is an injected port. */
export class UserService {
  constructor(
    private readonly repo: UserRepository,
    private readonly hasher: PasswordHasher,
  ) {}

  list(): Promise<User[]> {
    return this.repo.list();
  }

  touchLastSeen(id: string): Promise<void> {
    return this.repo.touchLastSeen(id);
  }

  async getById(id: string): Promise<User> {
    const user = await this.repo.findById(id);
    if (!user) throw new NotFoundError("User", id);
    return user;
  }

  /**
   * The extra numbers as stored: no repeats, never the main one. And no number
   * (main or extra) of ANOTHER user — the WhatsApp bot answers a phone only
   * when it is of exactly one person, so a shared number would silence both.
   */
  private async phonesFor(
    userId: string | null,
    phone: string | null,
    extraPhones: string[],
  ): Promise<string[]> {
    const extras: string[] = [];
    for (const p of extraPhones) {
      if (phone && samePhone(p, phone)) continue;
      if (!extras.some((e) => samePhone(e, p))) extras.push(p);
    }
    // Only the owners of THESE numbers, by canonical key (the database also
    // refuses a repeated key, so a race between two saves can't slip through).
    const keyOf = (p: string) => canonicalPhone(p);
    const keys = [phone, ...extras].map((p) => (p ? keyOf(p) : null)).filter((k): k is string => !!k);
    const owners = (await this.repo.phoneOwners(keys)).filter((o) => o.userId !== userId);
    const ownerOf = (p: string) => owners.find((o) => o.phoneKey === keyOf(p));
    const mainOwner = phone ? ownerOf(phone) : undefined;
    if (mainOwner) {
      const message = `Este telefone já está no cadastro de ${mainOwner.name}`;
      throw new ConflictError(message, { phone: message });
    }
    for (const p of extras) {
      const owner = ownerOf(p);
      if (owner) {
        const message = `O telefone ${formatBrPhone(p)} já está no cadastro de ${owner.name}`;
        throw new ConflictError(message, { extraPhones: message });
      }
    }
    return extras;
  }

  async create(input: CreateUserInput): Promise<User> {
    const data = createUserSchema.parse(input);
    const extraPhones = await this.phonesFor(null, data.phone, data.extraPhones ?? []);
    const passwordHash = await this.hasher.hash(data.password);
    return this.repo.create({
      name: data.name,
      email: data.email,
      cpf: data.cpf,
      phone: data.phone,
      extraPhones,
      birthDate: data.birthDate,
      role: data.role,
      passwordHash,
    });
  }

  async update(id: string, input: UpdateUserInput): Promise<User> {
    const data = updateUserSchema.parse(input);
    const current = await this.getById(id); // 404 if missing
    // Left out = the stored ones (still checked against the new main phone).
    const extraPhones = await this.phonesFor(id, data.phone, data.extraPhones ?? current.extraPhones);
    return this.repo.update(id, { ...data, extraPhones });
  }

  async updatePassword(input: UpdatePasswordInput): Promise<void> {
    const { currentPassword, newPassword } = updatePasswordSchema.parse({
      currentPassword: input.currentPassword,
      newPassword: input.newPassword,
    });

    // The "current password" always authenticates the ACTOR performing the
    // change — never the target account. When an admin resets a third party's
    // password, they confirm their own; for a self-change the actor is the
    // target, so it collapses to the classic "confirm your own password" flow.
    const actorHash = await this.repo.getPasswordHash(input.actorId);
    if (!actorHash) throw new NotFoundError("User", input.actorId);

    const valid = await this.hasher.compare(currentPassword, actorHash);
    if (!valid) throw new ValidationError("Senha atual incorreta");

    await this.getById(input.targetId); // 404 if the target is missing

    const newHash = await this.hasher.hash(newPassword);
    await this.repo.updatePasswordHash(input.targetId, newHash);
  }

  /** The staff user who owns this number (main or extra), by its canonical key. */
  async findByPhone(phone: string): Promise<User | null> {
    const key = canonicalPhone(phone);
    return key ? this.repo.findByPhoneKey(key) : null;
  }

  async delete(id: string): Promise<void> {
    await this.getById(id); // 404 if missing
    await this.repo.delete(id);
  }
}
