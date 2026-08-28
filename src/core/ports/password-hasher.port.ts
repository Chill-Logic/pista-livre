/** Outbound port for password hashing. Keeps bcrypt (or argon2…) out of the domain. */
export interface PasswordHasher {
  hash(plain: string): Promise<string>;
  compare(plain: string, hash: string): Promise<boolean>;
}
