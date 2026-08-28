import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/atoms/button";
import { VehicleForm } from "@/components/organisms/vehicle-form";
import { container } from "@/infra/container";
import { NotFoundError } from "@/core/shared/errors";
import type { Vehicle } from "@/core/vehicles/vehicle.entity";
import { updateVehicleAction } from "../../actions";

export default async function EditVehiclePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  let vehicle: Vehicle;
  try {
    vehicle = await container.vehicles.getById(id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }

  const [types, categories, brands, models, years] = await Promise.all([
    container.vehicleTypes.list(),
    container.categories.list(),
    container.brands.list(),
    container.models.list(),
    container.vehicles.listYears(),
  ]);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center gap-3">
        <Button asChild variant="link" className="px-0 text-muted-foreground">
          <Link href={`/gestao/veiculos/${vehicle.id}`}>← {vehicle.plate}</Link>
        </Button>
        <h1 className="text-2xl font-bold">Editar veículo</h1>
      </div>

      <VehicleForm
        action={updateVehicleAction}
        vehicle={vehicle}
        submitLabel="Salvar alterações"
        types={types}
        categories={categories}
        brands={brands}
        models={models}
        years={years}
      />
    </div>
  );
}
