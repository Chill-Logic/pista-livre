import Link from "next/link";
import { Card } from "@/components/atoms/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/atoms/table";
import { StatusBadge } from "@/components/molecules/status-badge";
import { ratePeriodSuffix } from "@/lib/labels";
import type { Vehicle } from "@/core/vehicles/vehicle.entity";

export function VehiclesTable({ vehicles }: { vehicles: Vehicle[] }) {
  if (vehicles.length === 0) {
    return (
      <Card className="p-6 text-sm text-muted-foreground">
        Nenhum veículo encontrado.
      </Card>
    );
  }

  return (
    <Card className="overflow-hidden">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Placa</TableHead>
            <TableHead>Tipo</TableHead>
            <TableHead>Veículo</TableHead>
            <TableHead>Valor</TableHead>
            <TableHead>Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {vehicles.map((v) => (
            <TableRow key={v.id}>
              <TableCell className="font-mono font-medium">
                <Link href={`/gestao/veiculos/${v.id}`} className="hover:text-primary">
                  {v.plate}
                </Link>
              </TableCell>
              <TableCell>
                {v.type.name}
                <span className="text-muted-foreground"> · {v.category.name}</span>
              </TableCell>
              <TableCell>
                {v.brand.name} {v.model.name} · {v.year}
              </TableCell>
              <TableCell>
                R$ {v.rate.toFixed(2)} /{ratePeriodSuffix(v.ratePeriod)}
              </TableCell>
              <TableCell>
                <StatusBadge status={v.status} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}
