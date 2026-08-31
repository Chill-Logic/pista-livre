import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/atoms/button";
import { Card, CardContent } from "@/components/atoms/card";
import { RentalForm } from "@/components/organisms/rental-form";
import type { SelectOption } from "@/components/molecules/select-field";
import { container } from "@/infra/container";
import { NotFoundError } from "@/core/shared/errors";
import type { Rental } from "@/core/rentals/rental.entity";
import { updateRentalAction } from "../../actions";

export default async function EditRentalPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  let rental: Rental;
  try {
    rental = await container.rentals.getById(id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }

  const [customers, vehicles] = await Promise.all([
    container.customers.list({ page: 1, pageSize: 100 }),
    // Só veículos disponíveis, mas o já vinculado à locação precisa continuar
    // selecionável (senão o form perde a seleção atual) — garantido abaixo.
    container.vehicles.list({ status: "AVAILABLE", page: 1, pageSize: 100 }),
  ]);

  const customerOptions: SelectOption[] = customers.items.map((c) => ({
    value: c.id,
    label: `${c.name} · ${c.document}`,
  }));
  const vehicleOptions: SelectOption[] = vehicles.items.map((v) => ({
    value: v.id,
    label: `${v.brand.name} ${v.model.name} · ${v.plate}`,
  }));
  // O veículo atual da locação costuma estar RENTED (fora do filtro AVAILABLE);
  // inclui-o no topo para não sumir da seleção.
  if (!vehicleOptions.some((o) => o.value === rental.vehicle.id)) {
    vehicleOptions.unshift({
      value: rental.vehicle.id,
      label: `${rental.vehicle.brand} ${rental.vehicle.model} · ${rental.vehicle.plate}`,
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Button asChild variant="link" className="px-0 text-muted-foreground">
          <Link href={`/gestao/locacoes/${id}`}>← {rental.code}</Link>
        </Button>
        <h1 className="text-2xl font-bold">Editar locação</h1>
      </div>

      <Card>
        <CardContent className="pt-6">
          <RentalForm
            action={updateRentalAction}
            customerOptions={customerOptions}
            vehicleOptions={vehicleOptions}
            rental={rental}
            mode="edit"
            submitLabel="Salvar alterações"
          />
        </CardContent>
      </Card>
    </div>
  );
}
