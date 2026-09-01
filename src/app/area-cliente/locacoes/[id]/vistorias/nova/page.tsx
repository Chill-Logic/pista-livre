import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Button } from "@/components/atoms/button";
import { Card, CardContent } from "@/components/atoms/card";
import { InspectionForm } from "@/components/organisms/inspection-form";
import { container } from "@/infra/container";
import { requireCustomer } from "@/lib/customer-auth";
import { NotFoundError } from "@/core/shared/errors";
import type { Rental } from "@/core/rentals/rental.entity";
import { createCustomerInspectionAction } from "@/app/area-cliente/actions";

function isClosed(status: Rental["status"]): boolean {
  return (
    status === "RETURNED" || status === "CANCELLED" || status === "WITHDRAWN"
  );
}

export default async function CustomerNewInspectionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const customer = await requireCustomer();

  let rental: Rental;
  try {
    rental = await container.rentals.getById(id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
  if (rental.customer.id !== customer.id) notFound();
  if (isClosed(rental.status)) redirect(`/area-cliente/locacoes/${id}`);

  const vehicle = await container.vehicles.getById(rental.vehicle.id);
  const requirements =
    await container.inspectionRequirements.listByVehicleType(vehicle.type.id);

  return (
    <div className="space-y-4">
      <Button asChild variant="link" className="px-0 text-muted-foreground">
        <Link href={`/area-cliente/locacoes/${id}`}>← {rental.code}</Link>
      </Button>
      <div>
        <h1 className="text-xl font-bold">Realizar vistoria</h1>
        <p className="text-sm text-muted-foreground">
          {rental.vehicle.brand} {rental.vehicle.model} · {rental.vehicle.plate}
        </p>
      </div>

      <Card>
        <CardContent className="pt-6">
          <InspectionForm
            vehicleId={rental.vehicle.id}
            requirements={requirements}
            action={createCustomerInspectionAction}
            rentalId={id}
            lockedActor="LESSEE"
          />
        </CardContent>
      </Card>
    </div>
  );
}
