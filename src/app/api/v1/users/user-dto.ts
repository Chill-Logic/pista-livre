import type { Document } from "@/core/documents/document.entity";
import type { User } from "@/core/users/user.entity";
import { toDocumentDto } from "@/app/api/v1/document-dto";

/** A body field that should be a list of strings (anything else = empty list). */
export function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

/** A staff user in the list. The entity never carries the password hash. */
export function toUserListDto(u: User) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    lastLoginAt: u.lastLoginAt,
    /** PWA: used the installed app (first/last) and clicked "Instalar". */
    pwaFirstUsedAt: u.pwaFirstUsedAt,
    pwaLastUsedAt: u.pwaLastUsedAt,
    pwaInstalledAt: u.pwaInstalledAt,
    createdAt: u.createdAt,
  };
}

/** Detail: + CPF (digits, as the gestão shows it masked), phone, extraPhones, birth date and the user's documents. */
export function toUserDetailDto(u: User, documents: Document[] = []) {
  return {
    ...toUserListDto(u),
    cpf: u.cpf,
    phone: u.phone,
    /** Other numbers of the same person (the WhatsApp bot answers them as this user). */
    extraPhones: u.extraPhones,
    documents: documents.map(toDocumentDto),
    birthDate: u.birthDate,
    updatedAt: u.updatedAt,
  };
}
