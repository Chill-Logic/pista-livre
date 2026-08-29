import Link from "next/link";
import { ClipboardCheck } from "lucide-react";
import { Button } from "@/components/atoms/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { inspectionActorLabel, inspectionTypeLabel } from "@/lib/labels";
import { formatDate } from "@/lib/format";
import type { Inspection } from "@/core/inspections/inspection.entity";

/** Vistorias card for a vehicle: history (oldest → newest) + current km. */
export function VehicleInspections({
  vehicleId,
  inspections,
  currentMileage,
}: {
  vehicleId: string;
  inspections: Inspection[];
  currentMileage: number | null;
}) {
  return (
    <Card>
      <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle>Vistorias</CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            Quilometragem atual:{" "}
            {currentMileage != null
              ? `${currentMileage.toLocaleString("pt-BR")} km`
              : "—"}
          </p>
        </div>
        <Button asChild>
          <Link href={`/gestao/veiculos/${vehicleId}/vistorias/nova`}>
            Nova vistoria
          </Link>
        </Button>
      </CardHeader>
      <CardContent>
        {inspections.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nenhuma vistoria registrada ainda.
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border">
            {inspections.map((insp) => {
              const photos = insp.items.filter((i) => i.kind === "PHOTO").length;
              return (
                <li key={insp.id}>
                  <Link
                    href={`/gestao/veiculos/${vehicleId}/vistorias/${insp.id}`}
                    className="flex items-center gap-3 p-3 transition-colors hover:bg-muted/50"
                  >
                    <ClipboardCheck className="h-5 w-5 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">
                        {inspectionTypeLabel(insp.type)}
                        {insp.mileage != null
                          ? ` · ${insp.mileage.toLocaleString("pt-BR")} km`
                          : ""}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {formatDate(insp.createdAt)} ·{" "}
                        {inspectionActorLabel(insp.performedBy)}
                        {photos ? ` · ${photos} foto(s)` : ""}
                      </p>
                    </div>
                    <span className="text-xs text-muted-foreground">Ver →</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
