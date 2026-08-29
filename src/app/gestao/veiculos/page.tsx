import Link from "next/link";
import { Button } from "@/components/atoms/button";
import { VehicleFilters } from "@/components/organisms/vehicle-filters";
import { VehiclesInfiniteList } from "@/components/organisms/vehicles-infinite-list";
import { rentersForVehicles } from "@/app/gestao/veiculos/actions";
import { container } from "@/infra/container";
import {
  VEHICLE_STATUSES,
  VEHICLES_PAGE_SIZE,
} from "@/core/vehicles/vehicle.entity";

interface SearchParams {
  status?: string;
  typeSlug?: string;
  search?: string;
}

export default async function VehiclesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const status = VEHICLE_STATUSES.includes(params.status as never)
    ? (params.status as never)
    : undefined;
  const typeSlug = params.typeSlug || undefined;
  const search = params.search || undefined;

  const [types, page] = await Promise.all([
    container.vehicleTypes.list(),
    container.vehicles.list({
      status,
      typeSlug,
      search,
      page: 1,
      pageSize: VEHICLES_PAGE_SIZE,
    }),
  ]);

  const renters = await rentersForVehicles(page.items.map((v) => v.id));

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Veículos</h1>
        <Button asChild>
          <Link href="/gestao/veiculos/novo">+ Novo veículo</Link>
        </Button>
      </div>

      <VehicleFilters
        types={types}
        initial={{
          search: params.search,
          typeSlug: params.typeSlug,
          status: params.status,
        }}
      />

      <VehiclesInfiniteList
        // Remount (reset scroll state) whenever the filters change.
        key={`${status ?? ""}|${typeSlug ?? ""}|${search ?? ""}`}
        initialItems={page.items}
        initialHasMore={page.page < page.totalPages}
        initialRenters={renters}
        filters={{ status, typeSlug, search }}
      />
    </div>
  );
}
