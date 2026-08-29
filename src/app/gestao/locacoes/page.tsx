import Link from "next/link";
import { Button } from "@/components/atoms/button";
import { RentalFilters } from "@/components/organisms/rental-filters";
import { RentalsInfiniteList } from "@/components/organisms/rentals-infinite-list";
import { container } from "@/infra/container";
import {
  RENTALS_PAGE_SIZE,
  RENTAL_STATUSES,
  type RentalStatus,
} from "@/core/rentals/rental.entity";

export default async function RentalsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; search?: string }>;
}) {
  const { status, search } = await searchParams;
  const validStatus =
    status && (RENTAL_STATUSES as readonly string[]).includes(status)
      ? (status as RentalStatus)
      : undefined;

  const page = await container.rentals.list({
    status: validStatus,
    search: search || undefined,
    page: 1,
    pageSize: RENTALS_PAGE_SIZE,
  });

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Locações</h1>
        <Button asChild>
          <Link href="/gestao/locacoes/nova">+ Nova locação</Link>
        </Button>
      </div>

      <RentalFilters initial={{ search, status }} />

      <RentalsInfiniteList
        key={`${status ?? ""}|${search ?? ""}`}
        initialItems={page.items}
        initialHasMore={page.page < page.totalPages}
        filters={{ status: validStatus, search }}
      />
    </div>
  );
}
