import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/atoms/button";
import { Card, CardContent } from "@/components/atoms/card";
import { MaintenanceForm } from "@/components/organisms/maintenance-form";
import { container } from "@/infra/container";
import { NotFoundError } from "@/core/shared/errors";
import { todayInputDate } from "@/lib/maintenance-view";
import type { Vehicle } from "@/core/vehicles/vehicle.entity";

export default async function NewMaintenancePage({
  searchParams,
}: {
  searchParams: Promise<{ vehicleId?: string; rentalId?: string }>;
}) {
  const { vehicleId: vehicleIdParam, rentalId } = await searchParams;

  let vehicleId = vehicleIdParam ?? "";
  let rentalCode: string | null = null;
  let backHref = "/gestao/manutencoes";

  if (rentalId) {
    try {
      const rental = await container.rentals.getById(rentalId);
      vehicleId = rental.vehicle.id;
      rentalCode = rental.code;
      backHref = `/gestao/locacoes/${rentalId}`;
    } catch (error) {
      if (error instanceof NotFoundError) notFound();
      throw error;
    }
  } else if (vehicleId) {
    backHref = `/gestao/veiculos/${vehicleId}`;
  }

  if (!vehicleId) notFound();

  let vehicle: Vehicle;
  try {
    vehicle = await container.vehicles.getById(vehicleId);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }

  const providers = await container.maintenances.distinctProviders();

  return (
    <div className="space-y-4">
      <Button asChild variant="link" className="px-0 text-muted-foreground">
        <Link href={backHref}>← Voltar</Link>
      </Button>
      <div>
        <h1 className="text-2xl font-bold">Registrar manutenção</h1>
        <p className="text-sm text-muted-foreground">
          {vehicle.type.name} · {vehicle.brand.name} {vehicle.model.name} ·{" "}
          {vehicle.plate}
          {rentalCode ? ` · locação ${rentalCode}` : ""}
        </p>
      </div>

      <Card>
        <CardContent className="pt-6">
          <MaintenanceForm
            vehicleId={vehicleId}
            rentalId={rentalId}
            defaultDate={todayInputDate()}
            providers={providers}
          />
        </CardContent>
      </Card>
    </div>
  );
}
