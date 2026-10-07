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
import { VehicleInspections } from "@/components/organisms/vehicle-inspections";
import { VehicleDocuments } from "@/components/organisms/vehicle-documents";
import { MaintenanceList } from "@/components/organisms/maintenance-list";
import { VehicleFinancings } from "@/components/organisms/vehicle-financings";
import { VehicleDebts } from "@/components/organisms/vehicle-debts";
import { VehicleSuppliers } from "@/components/organisms/vehicle-suppliers";
import { maintenanceRow, pickLatestMileage } from "@/lib/maintenance-view";
import { VehicleStatusPanel } from "@/components/organisms/vehicle-status-panel";
import { DeleteVehicleButton } from "@/components/molecules/delete-vehicle-button";
import { container } from "@/infra/container";
import { debtVehicleOptions } from "@/lib/debt-view";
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

  const [
    docs,
    docCategories,
    inspections,
    maintenances,
    inspReading,
    maintReading,
    financings,
    supplierLinks,
    allSuppliers,
    debts,
    debtCategories,
    customerPage,
    staffList,
    fleet,
  ] = await Promise.all([
    container.documents.listByOwner("VEHICLE", id),
    container.documentCategories.listForOwner("VEHICLE"),
    container.inspections.listByVehicle(id),
    container.maintenances.listByVehicle(id),
    container.inspections.latestMileageReading(id),
    container.maintenances.latestMileageReading(id),
    container.financings.listByVehicle(id),
    container.suppliers.linksByVehicle(id),
    container.suppliers.list(),
    container.debts.listByVehicle(id),
    container.documentCategories.listForOwner("DEBT"),
    container.customers.list({ page: 1, pageSize: 100 }),
    container.users.list(),
    container.vehicles.listAll(),
  ]);
  // Odometer = most recent km reading across vistorias and manutenções.
  const currentMileage = pickLatestMileage(inspReading, maintReading);

  const linkedSupplierIds = new Set(supplierLinks.map((l) => l.supplierId));
  const availableSuppliers = allSuppliers
    .filter((s) => s.scope === "VEHICLE" && !linkedSupplierIds.has(s.id))
    .map((s) => ({ id: s.id, name: s.name, base: s.monthlyAmount }));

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

      <VehicleInspections
        vehicleId={vehicle.id}
        inspections={inspections}
        currentMileage={currentMileage}
      />

      <Card>
        <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>Manutenções</CardTitle>
          <Button asChild variant="outline">
            <Link href={`/gestao/manutencoes/nova?vehicleId=${vehicle.id}`}>
              Registrar manutenção
            </Link>
          </Button>
        </CardHeader>
        <CardContent>
          {maintenances.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhuma manutenção registrada.
            </p>
          ) : (
            <MaintenanceList items={maintenances.map((m) => maintenanceRow(m))} />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Dívidas do veículo</CardTitle>
          <p className="text-xs text-muted-foreground">
            Financiamento, empréstimo que pagou um conserto, acordo — cada um
            com credor, parcelas e o que já foi pago. São as mesmas dívidas do
            Financeiro.
          </p>
        </CardHeader>
        <CardContent>
          <VehicleDebts
            vehicleId={vehicle.id}
            debts={debts}
            customers={customerPage.items.map((c) => ({
              id: c.id,
              name: c.name,
            }))}
            suppliers={allSuppliers.map((s) => ({ id: s.id, name: s.name }))}
            staff={staffList.map((u) => ({ id: u.id, name: u.name }))}
            vehicles={debtVehicleOptions(fleet)}
            attachmentCategories={debtCategories.map((c) => ({
              id: c.id,
              name: c.name,
            }))}
          />
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Financiamentos (legado)</CardTitle>
            <p className="text-xs text-muted-foreground">
              Substituído por Dívidas do veículo — recadastre aqui em cima para
              ganhar pagamentos, anexos e saldo.
            </p>
          </CardHeader>
          <CardContent>
            <VehicleFinancings vehicleId={vehicle.id} financings={financings} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Fornecedores do veículo</CardTitle>
          </CardHeader>
          <CardContent>
            <VehicleSuppliers
              vehicleId={vehicle.id}
              links={supplierLinks}
              available={availableSuppliers}
            />
          </CardContent>
        </Card>
      </div>

      <VehicleDocuments
        vehicleId={vehicle.id}
        documents={docs}
        categories={docCategories}
      />
    </div>
  );
}
