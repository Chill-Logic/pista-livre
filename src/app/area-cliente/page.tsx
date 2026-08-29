import Link from "next/link";
import { RentalStatusBadge } from "@/components/molecules/rental-status-badge";
import { container } from "@/infra/container";
import { requireCustomer } from "@/lib/customer-auth";
import { formatCurrency, formatCalendarDate } from "@/lib/format";
import { ratePeriodSuffix } from "@/lib/labels";
import type { Rental } from "@/core/rentals/rental.entity";

function isClosed(status: Rental["status"]): boolean {
  return status === "RETURNED" || status === "CANCELLED";
}

function period(r: Rental): string {
  const start = formatCalendarDate(r.startDate);
  return r.endDate ? `${start} – ${formatCalendarDate(r.endDate)}` : `${start} · em aberto`;
}

function RentalCard({ rental }: { rental: Rental }) {
  return (
    <Link
      href={`/area-cliente/locacoes/${rental.id}`}
      className="block rounded-lg border bg-card p-4 transition-colors hover:border-primary/40"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-sm font-medium">{rental.code}</span>
        <RentalStatusBadge status={rental.status} />
      </div>
      <p className="mt-2 text-sm font-medium">
        {rental.vehicle.brand} {rental.vehicle.model}
        <span className="text-muted-foreground"> · {rental.vehicle.plate}</span>
      </p>
      <p className="mt-1 text-xs text-muted-foreground">{period(rental)}</p>
      <p className="mt-2 text-sm font-semibold text-primary">
        {formatCurrency(rental.rate)}
        <span className="text-xs font-normal text-muted-foreground">
          {" "}
          /{ratePeriodSuffix(rental.ratePeriod)}
        </span>
      </p>
    </Link>
  );
}

export default async function CustomerHomePage() {
  const customer = await requireCustomer();
  const rentals = await container.rentals.listByCustomer(customer.id);

  const current = rentals.filter((r) => !isClosed(r.status));
  const past = rentals.filter((r) => isClosed(r.status));

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold">Olá, {customer.name.split(" ")[0]}</h1>
        <p className="text-sm text-muted-foreground">
          Suas locações na Pista Livre.
        </p>
      </div>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-muted-foreground">
          Locação atual
        </h2>
        {current.length === 0 ? (
          <p className="rounded-lg border bg-card p-6 text-sm text-muted-foreground">
            Você não tem locações em andamento.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {current.map((r) => (
              <RentalCard key={r.id} rental={r} />
            ))}
          </div>
        )}
      </section>

      {past.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-muted-foreground">
            Histórico (somente leitura)
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {past.map((r) => (
              <RentalCard key={r.id} rental={r} />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
