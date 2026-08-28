import bcrypt from "bcryptjs";
import type { PasswordHasher } from "@/core/ports/password-hasher.port";

export class BcryptHasher implements PasswordHasher {
  constructor(private readonly rounds = 10) {}

  hash(plain: string): Promise<string> {
    return bcrypt.hash(plain, this.rounds);
  }

  compare(plain: string, hash: string): Promise<boolean> {
    return bcrypt.compare(plain, hash);
  }
}
