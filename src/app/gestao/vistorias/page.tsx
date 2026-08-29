import {
  InspectionsList,
  type InspectionRow,
} from "@/components/organisms/inspections-list";
import { container } from "@/infra/container";
import { inspectionActorLabel, inspectionTypeLabel } from "@/lib/labels";
import { formatDateTime } from "@/lib/format";

/** Global inspections list: which vehicle/plate, attachment count and who did it. */
export default async function VistoriasPage() {
  const [inspections, users] = await Promise.all([
    container.inspections.listAll(),
    container.users.list(),
  ]);
  const userName = new Map(users.map((u) => [u.id, u.name]));

  const rows: InspectionRow[] = inspections.map((i) => {
    const actor = inspectionActorLabel(i.performedBy);
    const name = i.performedByUserId
      ? userName.get(i.performedByUserId)
      : null;
    return {
      id: i.id,
      href: `/gestao/veiculos/${i.vehicleId}/vistorias/${i.id}`,
      plate: i.plate,
      vehicleLabel: i.vehicleLabel,
      typeLabel: inspectionTypeLabel(i.type),
      attachments: i.attachments,
      who: name ? `${actor} · ${name}` : actor,
      dateLabel: formatDateTime(i.createdAt),
    };
  });

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Vistorias</h1>

      {rows.length === 0 ? (
        <p className="rounded-lg border bg-card p-6 text-sm text-muted-foreground">
          Nenhuma vistoria registrada ainda.
        </p>
      ) : (
        <InspectionsList items={rows} />
      )}
    </div>
  );
}
