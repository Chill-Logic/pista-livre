import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/atoms/button";
import { Badge } from "@/components/atoms/badge";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { DocumentUploadDialog } from "@/components/organisms/document-upload-dialog";
import { DocumentsList } from "@/components/organisms/documents-list";
import { ConfirmActionButton } from "@/components/molecules/confirm-action-button";
import { container } from "@/infra/container";
import { NotFoundError } from "@/core/shared/errors";
import { FILE_ACCEPT } from "@/core/documents/document.entity";
import type { Maintenance } from "@/core/maintenances/maintenance.entity";
import { formatCurrency, formatCalendarDate, formatDateTime } from "@/lib/format";
import { maintenanceServiceLabel, maintenanceTypeLabel } from "@/lib/labels";
import { deleteMaintenanceAction } from "@/app/gestao/manutencoes/actions";

export default async function MaintenanceDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  let maintenance: Maintenance;
  try {
    maintenance = await container.maintenances.getById(id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }

  const [vehicle, docs, categories, users] = await Promise.all([
    container.vehicles.getById(maintenance.vehicleId),
    container.documents.listByOwner("MAINTENANCE", id),
    container.documentCategories.listForOwner("MAINTENANCE"),
    container.users.list(),
  ]);
  const rental = maintenance.rentalId
    ? await container.rentals.getById(maintenance.rentalId).catch(() => null)
    : null;
  const performedBy = maintenance.performedByUserId
    ? users.find((u) => u.id === maintenance.performedByUserId)?.name ?? null
    : null;

  const backHref = rental
    ? `/gestao/locacoes/${rental.id}`
    : `/gestao/veiculos/${vehicle.id}`;

  const info: [string, React.ReactNode][] = [
    ["Tipo", maintenanceTypeLabel(maintenance.type)],
    ["Data", formatCalendarDate(maintenance.performedAt)],
    [
      "Veículo",
      <Link
        key="v"
        href={`/gestao/veiculos/${vehicle.id}`}
        className="hover:text-primary"
      >
        {vehicle.brand.name} {vehicle.model.name} · {vehicle.plate}
      </Link>,
    ],
    rental
      ? [
          "Locação",
          <Link
            key="r"
            href={`/gestao/locacoes/${rental.id}`}
            className="font-mono hover:text-primary"
          >
            {rental.code}
          </Link>,
        ]
      : ["Locação", "—"],
    [
      "Serviços",
      maintenance.services.length
        ? maintenance.services
            .map((code) => {
              const detail = maintenance.serviceDetails?.[code];
              const label = maintenanceServiceLabel(code);
              return detail ? `${label} (${detail})` : label;
            })
            .join(", ")
        : "—",
    ],
    [
      "Quilometragem",
      maintenance.mileage != null
        ? `${maintenance.mileage.toLocaleString("pt-BR")} km`
        : "—",
    ],
    [
      "Valor",
      maintenance.cost != null ? formatCurrency(maintenance.cost) : "—",
    ],
    ["Oficina / prestador", maintenance.provider ?? "—"],
    ["Registrado por", performedBy ?? "—"],
    ["Registrado em", formatDateTime(maintenance.createdAt)],
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button asChild variant="link" className="px-0 text-muted-foreground">
            <Link href={backHref}>← Voltar</Link>
          </Button>
          <h1 className="text-2xl font-bold">Manutenção</h1>
          <Badge variant="neutral">{maintenanceTypeLabel(maintenance.type)}</Badge>
        </div>
        <div className="flex items-center gap-2">
          <Button asChild variant="outline">
            <Link href={`/gestao/manutencoes/${id}/editar`}>Editar</Link>
          </Button>
          <ConfirmActionButton
            action={deleteMaintenanceAction}
            hidden={{ maintenanceId: id, returnTo: backHref }}
            title="Excluir manutenção?"
            description="Remove a manutenção e seus anexos. Não pode ser desfeito."
            triggerLabel="Excluir"
          />
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Detalhes</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {info.map(([label, value], i) => (
              <div key={i}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="text-sm font-medium">{value}</dd>
              </div>
            ))}
          </dl>
          {maintenance.description ? (
            <div className="mt-4">
              <dt className="text-xs text-muted-foreground">Descrição</dt>
              <dd className="whitespace-pre-wrap text-sm">
                {maintenance.description}
              </dd>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>Documentos (recibos, notas…)</CardTitle>
          <DocumentUploadDialog
            ownerType="MAINTENANCE"
            ownerId={id}
            categories={categories}
            accept={FILE_ACCEPT}
            buttonLabel="Anexar documentos"
          />
        </CardHeader>
        <CardContent>
          <DocumentsList
            documents={docs}
            ownerType="MAINTENANCE"
            ownerId={id}
            categories={categories}
          />
        </CardContent>
      </Card>
    </div>
  );
}
