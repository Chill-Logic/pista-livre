import type { Document } from "@/core/documents/document.entity";
import type { User } from "@/core/users/user.entity";
import { toDocumentDto } from "@/app/api/v1/document-dto";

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

/** Detail: + CPF (digits, as the gestão shows it masked), phone, birth date and the user's documents. */
export function toUserDetailDto(u: User, documents: Document[] = []) {
  return {
    ...toUserListDto(u),
    cpf: u.cpf,
    phone: u.phone,
    documents: documents.map(toDocumentDto),
    birthDate: u.birthDate,
    updatedAt: u.updatedAt,
  };
}
