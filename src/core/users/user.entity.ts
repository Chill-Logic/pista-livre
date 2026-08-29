export const USER_ROLES = ["ADMIN", "AGENT"] as const;

export type UserRole = (typeof USER_ROLES)[number];

/** Framework-agnostic user. Never carries the password hash. */
export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  cpf: string | null;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
