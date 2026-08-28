import Link from "next/link";
import { Button } from "@/components/atoms/button";
import { VehicleFilters } from "@/components/organisms/vehicle-filters";
import { VehiclesTable } from "@/components/organisms/vehicles-table";
import { container } from "@/infra/container";
import { VEHICLE_STATUSES } from "@/core/vehicles/vehicle.entity";

interface SearchParams {
  status?: string;
  typeSlug?: string;
  search?: string;
  page?: string;
}

export default async function VehiclesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const [types, page] = await Promise.all([
    container.vehicleTypes.list(),
    container.vehicles.list({
      status: VEHICLE_STATUSES.includes(params.status as never)
        ? (params.status as never)
        : undefined,
      typeSlug: params.typeSlug || undefined,
      search: params.search,
      page: Number(params.page) || 1,
      pageSize: 20,
    }),
  ]);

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

      <VehiclesTable vehicles={page.items} />

      <p className="text-xs text-muted-foreground">
        {page.total} veículo(s) · página {page.page} de {page.totalPages}
      </p>
    </div>
  );
}
