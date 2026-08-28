import Link from "next/link";
import { Button } from "@/components/atoms/button";
import { VehicleForm } from "@/components/organisms/vehicle-form";
import { container } from "@/infra/container";
import { createVehicleAction } from "../actions";

export default async function NewVehiclePage() {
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
          <Link href="/gestao/veiculos">← Veículos</Link>
        </Button>
        <h1 className="text-2xl font-bold">Novo veículo</h1>
      </div>

      <VehicleForm
        action={createVehicleAction}
        types={types}
        categories={categories}
        brands={brands}
        models={models}
        years={years}
      />
    </div>
  );
}
