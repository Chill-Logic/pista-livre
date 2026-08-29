import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/atoms/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { DeleteInspectionButton } from "@/components/molecules/delete-inspection-button";
import { container } from "@/infra/container";
import { formatDateTime } from "@/lib/format";
import { NotFoundError } from "@/core/shared/errors";
import type { Document } from "@/core/documents/document.entity";
import type { Inspection } from "@/core/inspections/inspection.entity";
import { inspectionActorLabel, inspectionTypeLabel } from "@/lib/labels";

export default async function InspectionDetailPage({
  params,
}: {
  params: Promise<{ id: string; inspectionId: string }>;
}) {
  const { id, inspectionId } = await params;

  let inspection: Inspection;
  try {
    inspection = await container.inspections.getById(inspectionId);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }

  const docs = await container.documents.listByOwner("INSPECTION", inspectionId);
  const docById = new Map<string, Document>(docs.map((d) => [d.id, d]));

  const photos = inspection.items.filter((i) => i.kind === "PHOTO");
  const checks = inspection.items.filter((i) => i.kind === "CHECK");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button asChild variant="link" className="px-0 text-muted-foreground">
            <Link href={`/gestao/veiculos/${id}`}>← Veículo</Link>
          </Button>
          <h1 className="text-2xl font-bold">
            {inspectionTypeLabel(inspection.type)}
          </h1>
        </div>
        <DeleteInspectionButton inspectionId={inspection.id} vehicleId={id} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Resumo</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <dt className="text-xs text-muted-foreground">Data</dt>
              <dd className="text-sm font-medium">
                {formatDateTime(inspection.createdAt)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Quilometragem</dt>
              <dd className="text-sm font-medium">
                {inspection.mileage != null
                  ? `${inspection.mileage.toLocaleString("pt-BR")} km`
                  : "—"}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Realizada por</dt>
              <dd className="text-sm font-medium">
                {inspectionActorLabel(inspection.performedBy)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Observações</dt>
              <dd className="text-sm font-medium">{inspection.notes ?? "—"}</dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      {photos.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Fotos</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {photos.map((item) => {
                const doc = item.documentId
                  ? docById.get(item.documentId)
                  : null;
                return (
                  <div key={item.id} className="space-y-1">
                    <p className="text-xs font-medium text-muted-foreground">
                      {item.label}
                    </p>
                    {doc ? (
                      <a href={doc.url} target="_blank" rel="noopener noreferrer">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={doc.url}
                          alt={item.label}
                          className="aspect-video w-full rounded-md border object-cover"
                        />
                      </a>
                    ) : (
                      <div className="flex aspect-video w-full items-center justify-center rounded-md border text-xs text-muted-foreground">
                        sem foto
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      ) : null}

      {checks.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Verificações</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-1 text-sm">
              {checks.map((item) => (
                <li key={item.id}>
                  {item.boolValue ? "✓" : "✗"} {item.label}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
