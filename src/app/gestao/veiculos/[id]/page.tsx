import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/atoms/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { VehicleDetailsCard } from "@/components/organisms/vehicle-details-card";
import { VehiclePhotos } from "@/components/organisms/vehicle-photos";
import { VehicleDocuments } from "@/components/organisms/vehicle-documents";
import { VehicleStatusPanel } from "@/components/organisms/vehicle-status-panel";
import { DeleteVehicleButton } from "@/components/molecules/delete-vehicle-button";
import { container } from "@/infra/container";
import { NotFoundError } from "@/core/shared/errors";
import type { Vehicle } from "@/core/vehicles/vehicle.entity";

export default async function VehicleDetailPage({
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

  const [docs, docCategories] = await Promise.all([
    container.documents.listByOwner("VEHICLE", id),
    container.documentCategories.listForOwner("VEHICLE"),
  ]);
  const photos = docs.filter((d) => d.category?.slug === "foto");
  const files = docs.filter((d) => d.category?.slug !== "foto");
  const fotoCategoryId = docCategories.find((c) => c.slug === "foto")?.id;
  const fileCategories = docCategories.filter((c) => c.slug !== "foto");

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Button asChild variant="link" className="px-0 text-muted-foreground">
            <Link href="/gestao/veiculos">← Veículos</Link>
          </Button>
          <h1 className="font-mono text-2xl font-bold">{vehicle.plate}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline">
            <a
              href={`/api/vehicles/${vehicle.id}/datasheet`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Gerar ficha técnica (PDF)
            </a>
          </Button>
          <Button asChild variant="outline">
            <Link href={`/gestao/veiculos/${vehicle.id}/editar`}>Editar</Link>
          </Button>
          <DeleteVehicleButton vehicleId={vehicle.id} plate={vehicle.plate} />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <VehicleDetailsCard vehicle={vehicle} />
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Status</CardTitle>
          </CardHeader>
          <CardContent>
            <VehicleStatusPanel
              vehicleId={vehicle.id}
              initialStatus={vehicle.status}
            />
          </CardContent>
        </Card>
      </div>

      <VehiclePhotos
        vehicleId={vehicle.id}
        photos={photos}
        categoryId={fotoCategoryId}
      />

      <VehicleDocuments
        vehicleId={vehicle.id}
        documents={files}
        categories={fileCategories}
      />
    </div>
  );
}
