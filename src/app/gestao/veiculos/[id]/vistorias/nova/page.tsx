import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/atoms/button";
import { Card, CardContent } from "@/components/atoms/card";
import { InspectionForm } from "@/components/organisms/inspection-form";
import { container } from "@/infra/container";
import { NotFoundError } from "@/core/shared/errors";
import type { Vehicle } from "@/core/vehicles/vehicle.entity";

export default async function NewInspectionPage({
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

  const requirements =
    await container.inspectionRequirements.listByVehicleType(vehicle.type.id);

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Button asChild variant="link" className="px-0 text-muted-foreground">
          <Link href={`/gestao/veiculos/${id}`}>← {vehicle.plate}</Link>
        </Button>
        <h1 className="text-2xl font-bold">Nova vistoria</h1>
      </div>
      <p className="text-sm text-muted-foreground">
        {vehicle.type.name} · {vehicle.brand.name} {vehicle.model.name}
      </p>

      <Card>
        <CardContent className="pt-6">
          <InspectionForm vehicleId={id} requirements={requirements} />
        </CardContent>
      </Card>
    </div>
  );
}
