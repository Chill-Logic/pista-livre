/** Quem faz aniversário: locatário (cliente) ou alguém da equipe (staff). */
export type BirthdayKind = "CUSTOMER" | "STAFF";

/** Row shape a repository returns for a birthday lookup. */
export interface BirthdayPerson {
  id: string;
  name: string;
  /** Calendar date stored at midnight UTC — read its UTC parts. */
  birthDate: Date;
}

export interface Birthday {
  id: string;
  name: string;
  kind: BirthdayKind;
  /** Age being completed today. */
  age: number;
}
