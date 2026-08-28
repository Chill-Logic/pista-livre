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
      role: data.role,
      passwordHash,
    });
  }

  async update(id: string, input: UpdateUserInput): Promise<User> {
    const data = updateUserSchema.parse(input);
    await this.getById(id); // 404 if missing
    return this.repo.update(id, data);
  }

  async updatePassword(id: string, input: UpdatePasswordInput): Promise<void> {
    const { currentPassword, newPassword } = updatePasswordSchema.parse(input);

    const currentHash = await this.repo.getPasswordHash(id);
    if (!currentHash) throw new NotFoundError("User", id);

    const valid = await this.hasher.compare(currentPassword, currentHash);
    if (!valid) throw new ValidationError("Senha atual incorreta");

    const newHash = await this.hasher.hash(newPassword);
    await this.repo.updatePasswordHash(id, newHash);
  }

  async delete(id: string): Promise<void> {
    await this.getById(id); // 404 if missing
    await this.repo.delete(id);
  }
}
