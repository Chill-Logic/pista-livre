import { MaintenanceList } from "@/components/organisms/maintenance-list";
import { container } from "@/infra/container";
import { maintenanceRow } from "@/lib/maintenance-view";

export default async function MaintenancesPage() {
  const items = await container.maintenances.listAll();
  const rows = items.map((m) =>
    maintenanceRow(m, `${m.vehicleLabel} · ${m.plate}`),
  );

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Manutenções</h1>

      {rows.length === 0 ? (
        <p className="rounded-lg border bg-card p-6 text-sm text-muted-foreground">
          Nenhuma manutenção registrada ainda. Registre a partir de um veículo ou
          de uma locação.
        </p>
      ) : (
        <MaintenanceList items={rows} />
      )}
    </div>
  );
}
