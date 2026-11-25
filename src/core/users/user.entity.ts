export const USER_ROLES = ["ADMIN", "AGENT"] as const;

export type UserRole = (typeof USER_ROLES)[number];

/** Framework-agnostic user. Never carries the password hash. */
export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  cpf: string | null;
  /** Digits only (area code + number). null = not informed. */
  phone: string | null;
  /**
   * Other numbers of the same person (the company's mobile they use): the
   * WhatsApp bot answers them as this user. Digits only; never the main one.
   */
  extraPhones: string[];
  /** Birth date (calendar date — format in UTC). null = not collected. */
  birthDate: Date | null;
  lastLoginAt: Date | null;
  /** PWA: first/last use of the installed app; "Instalar" clicked in the invite. */
  pwaFirstUsedAt: Date | null;
  pwaLastUsedAt: Date | null;
  pwaInstalledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
