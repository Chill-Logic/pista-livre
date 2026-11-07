import type { User } from "@/core/users/user.entity";

/** A staff user in the list. The entity never carries the password hash. */
export function toUserListDto(u: User) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    lastLoginAt: u.lastLoginAt,
    createdAt: u.createdAt,
  };
}

/** Detail: + CPF (digits, as the gestão shows it masked) and birth date. */
export function toUserDetailDto(u: User) {
  return {
    ...toUserListDto(u),
    cpf: u.cpf,
    birthDate: u.birthDate,
    updatedAt: u.updatedAt,
  };
}
