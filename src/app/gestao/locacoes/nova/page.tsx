import Link from "next/link";
import { Button } from "@/components/atoms/button";
import { Card, CardContent } from "@/components/atoms/card";
import { RentalForm } from "@/components/organisms/rental-form";
import type { SelectOption } from "@/components/molecules/select-field";
import { container } from "@/infra/container";
import { createRentalAction } from "../actions";

async function loadOptions(): Promise<{
  customers: SelectOption[];
  vehicles: SelectOption[];
}> {
  const [customers, vehicles] = await Promise.all([
    container.customers.list({ page: 1, pageSize: 100 }),
    // Só veículos disponíveis podem entrar numa nova locação.
    container.vehicles.list({ status: "AVAILABLE", page: 1, pageSize: 100 }),
  ]);
  return {
    customers: customers.items.map((c) => ({
      value: c.id,
      label: `${c.name} · ${c.document}`,
    })),
    vehicles: vehicles.items.map((v) => ({
      value: v.id,
      label: `${v.brand.name} ${v.model.name} · ${v.plate}`,
    })),
  };
}

export default async function NewRentalPage() {
  const { customers, vehicles } = await loadOptions();

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Button asChild variant="link" className="px-0 text-muted-foreground">
          <Link href="/gestao/locacoes">← Locações</Link>
        </Button>
        <h1 className="text-2xl font-bold">Nova locação</h1>
      </div>

      <Card>
        <CardContent className="pt-6">
          <RentalForm
            action={createRentalAction}
            customerOptions={customers}
            vehicleOptions={vehicles}
            mode="create"
            submitLabel="Criar locação"
          />
        </CardContent>
      </Card>
    </div>
  );
}
