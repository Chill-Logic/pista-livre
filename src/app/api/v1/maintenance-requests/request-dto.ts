import type { MaintenanceRequestView } from "@/core/maintenance-requests/maintenance-request.entity";
import { toDocumentDto } from "@/app/api/v1/document-dto";
import { container } from "@/infra/container";

/** What the screens get for a request (+ its files: the dashboard photo first). */
export async function requestDtos(views: MaintenanceRequestView[]) {
  const docs = views.length
    ? await container.documents.listByOwnerIds("MAINTENANCE_REQUEST", views.map((v) => v.id))
    : [];
  return views.map((v) => ({
    id: v.id,
    status: v.status,
    origin: v.origin,
    kind: v.kind,
    description: v.description,
    services: v.services,
    mileage: v.mileage,
    createdAt: v.createdAt,
    vehicle: v.vehicle,
    rental: v.rental,
    customer: v.customer,
    requestedByName: v.requestedByName,
    resolvedByName: v.resolvedByName,
    resolvedAt: v.resolvedAt,
    resolutionNote: v.resolutionNote,
    maintenance: v.maintenance,
    customerDebt: v.customerDebt,
    documents: docs
      .filter((d) => d.ownerId === v.id)
      .sort((a, b) => Number(b.category?.slug === "painel-hodometro") - Number(a.category?.slug === "painel-hodometro"))
      .map(toDocumentDto),
  }));
}

export async function requestDto(id: string) {
  return (await requestDtos([await container.maintenanceRequests.view(id)]))[0];
}
