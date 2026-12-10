import type { BirthdayPerson } from "../birthdays/birthday.entity";
import type { User, UserRole } from "./user.entity";

export interface CreateUserData {
  name: string;
  email: string;
  cpf: string;
  phone?: string | null;
  /** Left out = keeps what is stored. */
  extraPhones?: string[];
  birthDate: Date | null;
  passwordHash: string;
  role: UserRole;
}

export interface UpdateUserData {
  name: string;
  email: string;
  cpf: string;
  phone?: string | null;
  /** Left out = keeps what is stored. */
  extraPhones?: string[];
  birthDate: Date | null;
  role: UserRole;
}

export interface UserRepository {
  create(data: CreateUserData): Promise<User>;
  findById(id: string): Promise<User | null>;
  list(): Promise<User[]>;
  /** Users whose birth date falls on this calendar day (1-12 / 1-31). */
  findBirthdays(month: number, day: number): Promise<BirthdayPerson[]>;
  update(id: string, data: UpdateUserData): Promise<User>;
  getPasswordHash(id: string): Promise<string | null>;
  updatePasswordHash(id: string, passwordHash: string): Promise<void>;
  recordLogin(id: string): Promise<void>;
  /** Refresh "last seen" on activity, throttled (no-op if updated recently). */
  touchLastSeen(id: string): Promise<void>;
  delete(id: string): Promise<void>;
  /** How many administrators exist (the last one is protected). */
  countAdmins(): Promise<number>;
  /** Who holds each of these canonical phone keys (`canonicalPhone`), straight from the database. */
  phoneOwners(keys: string[]): Promise<{ phoneKey: string; userId: string; name: string }[]>;
  /** The user holding this canonical key, if any (the WhatsApp bot's "who is talking"). */
  findByPhoneKey(key: string): Promise<User | null>;
}
