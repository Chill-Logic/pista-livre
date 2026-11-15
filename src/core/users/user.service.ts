import { NotFoundError, ValidationError } from "../shared/errors";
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

  async create(input: CreateUserInput): Promise<User> {
    const data = createUserSchema.parse(input);
    const passwordHash = await this.hasher.hash(data.password);
    return this.repo.create({
      name: data.name,
      email: data.email,
      cpf: data.cpf,
      phone: data.phone,
      birthDate: data.birthDate,
      role: data.role,
      passwordHash,
    });
  }

  async update(id: string, input: UpdateUserInput): Promise<User> {
    const data = updateUserSchema.parse(input);
    await this.getById(id); // 404 if missing
    return this.repo.update(id, data);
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

  async delete(id: string): Promise<void> {
    await this.getById(id); // 404 if missing
    await this.repo.delete(id);
  }
}
