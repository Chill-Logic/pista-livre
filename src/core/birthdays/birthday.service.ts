import { calendarPartsInBrasilia } from "../shared/date";
import type { CustomerRepository } from "../customers/customer.repository";
import type { UserRepository } from "../users/user.repository";
import type { Birthday, BirthdayKind, BirthdayPerson } from "./birthday.entity";

function toBirthday(
  person: BirthdayPerson,
  kind: BirthdayKind,
  year: number,
): Birthday {
  return {
    id: person.id,
    name: person.name,
    kind,
    // Birth dates are calendar dates (midnight UTC) — read the UTC year so the
    // age never slips by one under a negative offset.
    age: year - person.birthDate.getUTCFullYear(),
  };
}

/**
 * Quem faz aniversário hoje. Negócio relacional: parabenizar o locatário (e o
 * colega de equipe) é operação, não enfeite — por isso vive no domínio e não
 * numa query solta do painel.
 */
export class BirthdayService {
  constructor(
    private readonly customers: CustomerRepository,
    private readonly users: UserRepository,
  ) {}

  async today(reference: Date = new Date()): Promise<Birthday[]> {
    const { year, month, day } = calendarPartsInBrasilia(reference);

    const [customers, staff] = await Promise.all([
      this.customers.findBirthdays(month, day),
      this.users.findBirthdays(month, day),
    ]);

    return [
      ...customers.map((c) => toBirthday(c, "CUSTOMER", year)),
      ...staff.map((u) => toBirthday(u, "STAFF", year)),
    ];
  }
}
