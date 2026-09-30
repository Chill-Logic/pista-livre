import Link from "next/link";
import { Badge } from "@/components/atoms/badge";
import type { Birthday } from "@/core/birthdays/birthday.entity";

function href(person: Birthday): string {
  return person.kind === "CUSTOMER"
    ? `/gestao/clientes/${person.id}`
    : `/gestao/usuarios/${person.id}`;
}

/**
 * Banner de aniversariantes do dia (locatários + equipe). Renderiza nada quando
 * não há ninguém — o painel segue como está.
 */
export function BirthdayBanner({ birthdays }: { birthdays: Birthday[] }) {
  if (!birthdays.length) return null;

  const plural = birthdays.length > 1;

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-primary/30 bg-primary/5 p-4 sm:flex-row sm:items-center">
      <div className="flex items-center gap-2">
        <span className="text-xl leading-none" aria-hidden>
          🎂
        </span>
        <p className="text-sm font-semibold">
          {plural ? "Aniversariantes de hoje" : "Aniversariante de hoje"}
        </p>
      </div>

      <ul className="flex flex-wrap gap-2 sm:ml-2">
        {birthdays.map((person) => (
          <li key={`${person.kind}-${person.id}`}>
            <Link
              href={href(person)}
              className="flex items-center gap-2 rounded-full border bg-card py-1 pl-3 pr-1.5 text-sm transition-colors hover:border-primary/40"
            >
              <span className="font-medium">{person.name}</span>
              <span className="text-xs text-muted-foreground">
                {person.age} anos
              </span>
              <Badge variant="neutral">
                {person.kind === "CUSTOMER" ? "Cliente" : "Equipe"}
              </Badge>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
