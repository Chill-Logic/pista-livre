import Link from "next/link";
import { FileText, Folder } from "lucide-react";
import { Button } from "@/components/atoms/button";
import { Input } from "@/components/atoms/input";
import { Card } from "@/components/atoms/card";
import { Breadcrumbs, type Crumb } from "@/components/molecules/breadcrumbs";
import { DocumentsList } from "@/components/organisms/documents-list";
import { FileViewDownload } from "@/components/molecules/file-view-download";
import { RenameDocumentButton } from "@/components/molecules/rename-document-button";
import { container } from "@/infra/container";
import { formatDate } from "@/lib/format";
import type {
  Document,
  DocumentOwnerType,
} from "@/core/documents/document.entity";

const OWNERS = [
  { seg: "veiculos", ownerType: "VEHICLE" as const, label: "Veículos" },
  { seg: "clientes", ownerType: "CUSTOMER" as const, label: "Clientes" },
  { seg: "locacoes", ownerType: "RENTAL" as const, label: "Locações" },
  { seg: "vistorias", ownerType: "INSPECTION" as const, label: "Vistorias" },
  { seg: "manutencoes", ownerType: "MAINTENANCE" as const, label: "Manutenções" },
  { seg: "fornecedores", ownerType: "SUPPLIER" as const, label: "Fornecedores" },
];
const UNCATEGORISED = { slug: "sem-categoria", name: "Sem categoria" };

function hrefFor(segments: string[]): string {
  return segments.length
    ? `/gestao/documentos?p=${segments.join("/")}`
    : "/gestao/documentos";
}

interface FolderItem {
  label: string;
  count: number;
  href: string;
}

export default async function DocumentsPage({
  searchParams,
}: {
  searchParams: Promise<{ p?: string; q?: string }>;
}) {
  const { p, q } = await searchParams;
  const query = (q ?? "").trim();
  const segments = (p ?? "").split("/").filter(Boolean);

  const docs = await container.documents.listAll();

  // Resolve owner names per type (folders show names, not ids).
  const idsOf = (t: DocumentOwnerType) => [
    ...new Set(docs.filter((d) => d.ownerType === t).map((d) => d.ownerId)),
  ];
  const [vehicles, customers, rentals, inspections, maintenances, suppliers] =
    await Promise.all([
      container.vehicles.byIds(idsOf("VEHICLE")),
      container.customers.byIds(idsOf("CUSTOMER")),
      container.rentals.byIds(idsOf("RENTAL")),
      container.inspections.byIds(idsOf("INSPECTION")),
      container.maintenances.byIds(idsOf("MAINTENANCE")),
      container.suppliers.list(),
    ]);
  // Vehicles referenced by those inspections/maintenances (for nicer labels).
  const refVehicles = await container.vehicles.byIds([
    ...new Set([
      ...inspections.map((i) => i.vehicleId),
      ...maintenances.map((m) => m.vehicleId),
    ]),
  ]);
  const refVehName = new Map(
    refVehicles.map((v) => [
      v.id,
      `${v.brand.name} ${v.model.name} · ${v.plate}`,
    ]),
  );
  const inspVehName = refVehName;
  const nameByType: Record<string, Map<string, string>> = {
    VEHICLE: new Map(
      vehicles.map((v) => [v.id, `${v.brand.name} ${v.model.name} · ${v.plate}`]),
    ),
    CUSTOMER: new Map(customers.map((c) => [c.id, c.name])),
    RENTAL: new Map(rentals.map((r) => [r.id, `${r.code} · ${r.customer.name}`])),
    INSPECTION: new Map(
      inspections.map((i) => [
        i.id,
        `${inspVehName.get(i.vehicleId) ?? "Veículo"} · vistoria ${formatDate(
          i.createdAt,
        )}`,
      ]),
    ),
    MAINTENANCE: new Map(
      maintenances.map((m) => [
        m.id,
        `${refVehName.get(m.vehicleId) ?? "Veículo"} · manutenção ${formatDate(
          m.performedAt,
        )}`,
      ]),
    ),
    SUPPLIER: new Map(suppliers.map((s) => [s.id, s.name])),
  };
  const ownerName = (t: string, id: string) => nameByType[t]?.get(id) ?? id;

  // Vehicle-scoped owner types nest one extra level (vehicle → event → cat) so
  // the same vehicle isn't repeated once per inspection/maintenance.
  const VEHICLE_SCOPED = new Set<DocumentOwnerType>(["INSPECTION", "MAINTENANCE"]);
  const eventVehicle = new Map<string, string>();
  const eventLabel = new Map<string, string>();
  const eventDate = new Map<string, Date>(); // for chronological ordering
  for (const i of inspections) {
    eventVehicle.set(i.id, i.vehicleId);
    eventLabel.set(i.id, `Vistoria ${formatDate(i.createdAt)}`);
    eventDate.set(i.id, i.createdAt);
  }
  for (const m of maintenances) {
    eventVehicle.set(m.id, m.vehicleId);
    eventLabel.set(m.id, `Manutenção ${formatDate(m.performedAt)}`);
    eventDate.set(m.id, m.performedAt);
  }
  const vehLabel = (vid: string) => refVehName.get(vid) ?? "Veículo";

  const catSlug = (d: Document) => d.category?.slug ?? UNCATEGORISED.slug;
  const catName = (d: Document) => d.category?.name ?? UNCATEGORISED.name;

  // Where a document lives (label + link to its folder) — for search results.
  const locate = (d: Document) => {
    const o = OWNERS.find((x) => x.ownerType === d.ownerType);
    const seg = o?.seg ?? d.ownerType.toLowerCase();
    if (o && VEHICLE_SCOPED.has(d.ownerType)) {
      const vid = eventVehicle.get(d.ownerId) ?? "?";
      return {
        location: `${o.label} › ${vehLabel(vid)} › ${eventLabel.get(d.ownerId) ?? ""} › ${catName(d)}`,
        href: hrefFor([seg, vid, d.ownerId, catSlug(d)]),
      };
    }
    return {
      location: `${o?.label ?? d.ownerType} › ${ownerName(d.ownerType, d.ownerId)} › ${catName(d)}`,
      href: hrefFor([seg, d.ownerId, catSlug(d)]),
    };
  };

  // Cross-type filename/owner/category search — the quick way to find a file.
  const matches = query
    ? docs
        .filter((d) =>
          `${d.filename} ${ownerName(d.ownerType, d.ownerId)} ${d.category?.name ?? ""}`
            .toLowerCase()
            .includes(query.toLowerCase()),
        )
        .slice(0, 100)
    : [];

  const crumbs: Crumb[] = [
    { label: "Documentos", href: "/gestao/documentos" },
  ];
  let folders: FolderItem[] = [];
  let files: Document[] = [];

  const owner = OWNERS.find((o) => o.seg === segments[0]);
  const isVS = owner ? VEHICLE_SCOPED.has(owner.ownerType) : false;
  const ownerDocs = owner
    ? docs.filter((d) => d.ownerType === owner.ownerType)
    : [];

  // The ownerId handed to DocumentsList at the files level (the real doc owner).
  let filesOwnerId = segments[1] ?? "";

  // Group a set of docs into category folders at the given path prefix.
  const categoryFolders = (owned: Document[], prefix: string[]): FolderItem[] => {
    const byCat = new Map<string, { name: string; count: number }>();
    for (const d of owned) {
      const slug = catSlug(d);
      const entry = byCat.get(slug) ?? { name: catName(d), count: 0 };
      entry.count++;
      byCat.set(slug, entry);
    }
    return [...byCat.entries()]
      .map(([slug, { name, count }]) => ({
        label: name,
        count,
        href: hrefFor([...prefix, slug]),
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
  };

  if (segments.length === 0) {
    // Root — one folder per owner type that has documents.
    crumbs[0] = { label: "Documentos" };
    folders = OWNERS.map((o) => ({
      o,
      count: docs.filter((d) => d.ownerType === o.ownerType).length,
    }))
      .filter((x) => x.count > 0)
      .map(({ o, count }) => ({
        label: o.label,
        count,
        href: hrefFor([o.seg]),
      }));
  } else if (owner && !isVS) {
    // Non-vehicle-scoped: owner → category → files (3 levels).
    if (segments.length === 1) {
      crumbs.push({ label: owner.label });
      const byOwner = new Map<string, number>();
      for (const d of ownerDocs) {
        byOwner.set(d.ownerId, (byOwner.get(d.ownerId) ?? 0) + 1);
      }
      folders = [...byOwner.entries()]
        .map(([id, count]) => ({
          label: ownerName(owner.ownerType, id),
          count,
          href: hrefFor([owner.seg, id]),
        }))
        .sort((a, b) => a.label.localeCompare(b.label));
    } else if (segments.length === 2) {
      const ownerId = segments[1];
      crumbs.push({ label: owner.label, href: hrefFor([owner.seg]) });
      crumbs.push({ label: ownerName(owner.ownerType, ownerId) });
      folders = categoryFolders(
        ownerDocs.filter((d) => d.ownerId === ownerId),
        [owner.seg, ownerId],
      );
    } else if (segments.length === 3) {
      const [, ownerId, slug] = segments;
      files = ownerDocs.filter(
        (d) => d.ownerId === ownerId && catSlug(d) === slug,
      );
      filesOwnerId = ownerId;
      crumbs.push({ label: owner.label, href: hrefFor([owner.seg]) });
      crumbs.push({
        label: ownerName(owner.ownerType, ownerId),
        href: hrefFor([owner.seg, ownerId]),
      });
      crumbs.push({ label: files[0] ? catName(files[0]) : slug });
    }
  } else if (owner && isVS) {
    // Vehicle-scoped: vehicle → event → category → files (4 levels).
    if (segments.length === 1) {
      crumbs.push({ label: owner.label });
      const byVeh = new Map<string, number>();
      for (const d of ownerDocs) {
        const vid = eventVehicle.get(d.ownerId) ?? "?";
        byVeh.set(vid, (byVeh.get(vid) ?? 0) + 1);
      }
      folders = [...byVeh.entries()]
        .map(([vid, count]) => ({
          label: vehLabel(vid),
          count,
          href: hrefFor([owner.seg, vid]),
        }))
        .sort((a, b) => a.label.localeCompare(b.label));
    } else if (segments.length === 2) {
      const vehicleId = segments[1];
      crumbs.push({ label: owner.label, href: hrefFor([owner.seg]) });
      crumbs.push({ label: vehLabel(vehicleId) });
      const byEvent = new Map<string, number>();
      for (const d of ownerDocs) {
        if (eventVehicle.get(d.ownerId) !== vehicleId) continue;
        byEvent.set(d.ownerId, (byEvent.get(d.ownerId) ?? 0) + 1);
      }
      folders = [...byEvent.entries()]
        // Newest first by the event's real date (not the formatted label).
        .sort(
          ([a], [b]) =>
            (eventDate.get(b)?.getTime() ?? 0) -
            (eventDate.get(a)?.getTime() ?? 0),
        )
        .map(([eid, count]) => ({
          label: eventLabel.get(eid) ?? eid,
          count,
          href: hrefFor([owner.seg, vehicleId, eid]),
        }));
    } else if (segments.length === 3) {
      const [, vehicleId, eventId] = segments;
      crumbs.push({ label: owner.label, href: hrefFor([owner.seg]) });
      crumbs.push({
        label: vehLabel(vehicleId),
        href: hrefFor([owner.seg, vehicleId]),
      });
      crumbs.push({ label: eventLabel.get(eventId) ?? eventId });
      folders = categoryFolders(
        ownerDocs.filter((d) => d.ownerId === eventId),
        [owner.seg, vehicleId, eventId],
      );
    } else if (segments.length === 4) {
      const [, vehicleId, eventId, slug] = segments;
      files = ownerDocs.filter(
        (d) => d.ownerId === eventId && catSlug(d) === slug,
      );
      filesOwnerId = eventId;
      crumbs.push({ label: owner.label, href: hrefFor([owner.seg]) });
      crumbs.push({
        label: vehLabel(vehicleId),
        href: hrefFor([owner.seg, vehicleId]),
      });
      crumbs.push({
        label: eventLabel.get(eventId) ?? eventId,
        href: hrefFor([owner.seg, vehicleId, eventId]),
      });
      crumbs.push({ label: files[0] ? catName(files[0]) : slug });
    }
  }

  const editCategories =
    files.length > 0 && owner
      ? await container.documentCategories.listForOwner(owner.ownerType)
      : [];

  const empty = folders.length === 0 && files.length === 0;

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <h1 className="text-2xl font-bold">Documentos</h1>
        {query ? null : <Breadcrumbs items={crumbs} />}
        <form className="flex gap-2">
          <Input
            name="q"
            defaultValue={query}
            placeholder="Buscar documento por nome, cliente, veículo…"
            className="max-w-md"
          />
          <Button type="submit" variant="outline">
            Buscar
          </Button>
          {query ? (
            <Button asChild variant="ghost">
              <Link href="/gestao/documentos">Limpar</Link>
            </Button>
          ) : null}
        </form>
      </div>

      {query ? (
        matches.length === 0 ? (
          <p className="rounded-lg border bg-card p-6 text-sm text-muted-foreground">
            Nenhum documento encontrado para “{query}”.
          </p>
        ) : (
          <Card className="divide-y divide-border overflow-hidden">
            {matches.map((d) => {
              const loc = locate(d);
              return (
                <div key={d.id} className="flex items-center gap-3 px-4 py-3">
                  <FileText className="h-5 w-5 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{d.filename}</p>
                    <Link
                      href={loc.href}
                      className="block truncate text-xs text-muted-foreground hover:text-primary"
                    >
                      {loc.location}
                    </Link>
                  </div>
                  <FileViewDownload url={d.url} filename={d.filename} />
                  <RenameDocumentButton
                    documentId={d.id}
                    ownerType={d.ownerType}
                    ownerId={d.ownerId}
                    filename={d.filename}
                  />
                </div>
              );
            })}
          </Card>
        )
      ) : files.length > 0 && owner ? (
        <DocumentsList
          documents={files}
          ownerType={owner.ownerType}
          ownerId={filesOwnerId}
          categories={editCategories}
        />
      ) : (
        <Card className="divide-y divide-border overflow-hidden">
          {empty ? (
            <p className="p-6 text-sm text-muted-foreground">Pasta vazia.</p>
          ) : (
            folders.map((folder) => (
              <Link
                key={folder.href}
                href={folder.href}
                className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50"
              >
                <Folder className="h-5 w-5 shrink-0 text-primary" />
                <span className="flex-1 font-medium">{folder.label}</span>
                <span className="text-xs text-muted-foreground">
                  {folder.count} {folder.count === 1 ? "item" : "itens"}
                </span>
              </Link>
            ))
          )}
        </Card>
      )}
    </div>
  );
}
