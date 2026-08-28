import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { ratePeriodLabel } from "@/lib/labels";
import { formatCurrency } from "@/lib/format";
import type { Vehicle } from "@/core/vehicles/vehicle.entity";

export function VehicleDetailsCard({ vehicle }: { vehicle: Vehicle }) {
  const info: [string, string][] = [
    ["Tipo", vehicle.type.name],
    ["Categoria", vehicle.category.name],
    ["Marca / Modelo", `${vehicle.brand.name} ${vehicle.model.name}`],
    ["Ano", String(vehicle.year)],
    ["Cor", vehicle.color ?? "-"],
    ["Chassi", vehicle.chassis],
    ["Renavam", vehicle.renavam],
    ["Quilometragem", `${vehicle.mileage.toLocaleString("pt-BR")} km`],
    [
      "Valor",
      `${formatCurrency(vehicle.rate)} · ${ratePeriodLabel(vehicle.ratePeriod)}`,
    ],
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle>Detalhes</CardTitle>
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {info.map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="text-sm font-medium">{value}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}
