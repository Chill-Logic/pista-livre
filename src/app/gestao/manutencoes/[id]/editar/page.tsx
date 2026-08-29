import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/atoms/button";
import { Card, CardContent } from "@/components/atoms/card";
import { MaintenanceForm } from "@/components/organisms/maintenance-form";
import { container } from "@/infra/container";
import { NotFoundError } from "@/core/shared/errors";
import type { Maintenance } from "@/core/maintenances/maintenance.entity";
import { updateMaintenanceAction } from "@/app/gestao/manutencoes/actions";

function dateInput(date: Date): string {
  // performedAt is stored at midnight UTC; slice the UTC date.
  return date.toISOString().slice(0, 10);
}

export default async function EditMaintenancePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  let maintenance: Maintenance;
  try {
    maintenance = await container.maintenances.getById(id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }

  const [vehicle, providers] = await Promise.all([
    container.vehicles.getById(maintenance.vehicleId),
    container.maintenances.distinctProviders(),
  ]);

  return (
    <div className="space-y-4">
      <Button asChild variant="link" className="px-0 text-muted-foreground">
        <Link href={`/gestao/manutencoes/${id}`}>← Voltar</Link>
      </Button>
      <div>
        <h1 className="text-2xl font-bold">Editar manutenção</h1>
        <p className="text-sm text-muted-foreground">
          {vehicle.brand.name} {vehicle.model.name} · {vehicle.plate}
        </p>
      </div>

      <Card>
        <CardContent className="pt-6">
          <MaintenanceForm
            vehicleId={maintenance.vehicleId}
            rentalId={maintenance.rentalId ?? undefined}
            defaultDate={dateInput(maintenance.performedAt)}
            providers={providers}
            action={updateMaintenanceAction}
            maintenance={maintenance}
          />
        </CardContent>
      </Card>
    </div>
  );
}
