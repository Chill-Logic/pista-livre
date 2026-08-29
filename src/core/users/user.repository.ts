import type { User, UserRole } from "./user.entity";

export interface CreateUserData {
  name: string;
  email: string;
  cpf: string;
  passwordHash: string;
  role: UserRole;
}

export interface UpdateUserData {
  name: string;
  email: string;
  cpf: string;
  role: UserRole;
}

export interface UserRepository {
  create(data: CreateUserData): Promise<User>;
  findById(id: string): Promise<User | null>;
  list(): Promise<User[]>;
  update(id: string, data: UpdateUserData): Promise<User>;
  getPasswordHash(id: string): Promise<string | null>;
  updatePasswordHash(id: string, passwordHash: string): Promise<void>;
  recordLogin(id: string): Promise<void>;
  /** Refresh "last seen" on activity, throttled (no-op if updated recently). */
  touchLastSeen(id: string): Promise<void>;
  delete(id: string): Promise<void>;
}
