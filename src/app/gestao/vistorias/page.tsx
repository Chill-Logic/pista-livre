import {
  InspectionsList,
  type InspectionRow,
} from "@/components/organisms/inspections-list";
import { container } from "@/infra/container";
import { inspectionActorLabel, inspectionTypeLabel } from "@/lib/labels";
import { formatDateTime } from "@/lib/format";

/** Global inspections list: which vehicle/plate, attachments, origin and who. */
export default async function VistoriasPage() {
  const [inspections, users] = await Promise.all([
    container.inspections.listAll(),
    container.users.list(),
  ]);
  const userName = new Map(users.map((u) => [u.id, u.name]));

  // Resolve the lessee (customer) names for portal-made inspections.
  const customerIds = [
    ...new Set(
      inspections
        .map((i) => i.performedByCustomerId)
        .filter((v): v is string => Boolean(v)),
    ),
  ];
  const customers = await container.customers.byIds(customerIds);
  const customerName = new Map(customers.map((c) => [c.id, c.name]));

  const rows: InspectionRow[] = inspections.map((i) => {
    // Who: an agent (user), the lessee (customer), or a bare actor label.
    let who = inspectionActorLabel(i.performedBy);
    if (i.performedByUserId && userName.get(i.performedByUserId)) {
      who = `Agente · ${userName.get(i.performedByUserId)}`;
    } else if (i.performedByCustomerId && customerName.get(i.performedByCustomerId)) {
      who = `Locatário · ${customerName.get(i.performedByCustomerId)}`;
    }

    return {
      id: i.id,
      href: `/gestao/veiculos/${i.vehicleId}/vistorias/${i.id}`,
      plate: i.plate,
      vehicleLabel: i.vehicleLabel,
      typeLabel: inspectionTypeLabel(i.type),
      attachments: i.attachments,
      who,
      origin: i.rentalCode ? `Locação ${i.rentalCode}` : "Avulsa",
      originInRental: Boolean(i.rentalId),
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
