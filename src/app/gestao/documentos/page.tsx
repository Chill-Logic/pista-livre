import Link from "next/link";
import { FileText, Folder } from "lucide-react";
import { Card } from "@/components/atoms/card";
import { Breadcrumbs, type Crumb } from "@/components/molecules/breadcrumbs";
import { DeleteDocumentButton } from "@/components/molecules/delete-document-button";
import { FileViewDownload } from "@/components/molecules/file-view-download";
import { EditDocumentDialog } from "@/components/organisms/edit-document-dialog";
import { container } from "@/infra/container";
import { formatBytes } from "@/lib/format";
import type { Document } from "@/core/documents/document.entity";

const VEHICLES_SEGMENT = "veiculos";
const UNCATEGORISED = { slug: "sem-categoria", name: "Sem categoria" };

function hrefFor(segments: string[]): string {
  return segments.length ? `/gestao/documentos?p=${segments.join("/")}` : "/gestao/documentos";
}

interface FolderItem {
  label: string;
  count: number;
  href: string;
}

export default async function DocumentsPage({
  searchParams,
}: {
  searchParams: Promise<{ p?: string }>;
}) {
  const { p } = await searchParams;
  const segments = (p ?? "").split("/").filter(Boolean);

  const docs = await container.documents.listAll();

  // Resolve vehicle names (folders show the vehicle, not its id).
  const vehicleIds = [
    ...new Set(
      docs.filter((d) => d.ownerType === "VEHICLE").map((d) => d.ownerId),
    ),
  ];
  const vehicles = await container.vehicles.byIds(vehicleIds);
  const vehicleName = new Map(
    vehicles.map((v) => [v.id, `${v.brand.name} ${v.model.name} · ${v.plate}`]),
  );

  const catSlug = (d: Document) => d.category?.slug ?? UNCATEGORISED.slug;
  const catName = (d: Document) => d.category?.name ?? UNCATEGORISED.name;

  const crumbs: Crumb[] = [{ label: "Documentos", href: "/gestao/documentos" }];
  let folders: FolderItem[] = [];
  let files: Document[] = [];

  const vehicleDocs = docs.filter((d) => d.ownerType === "VEHICLE");

  if (segments.length === 0) {
    // Root — one folder per owner type that has documents.
    crumbs[0] = { label: "Documentos" };
    if (vehicleDocs.length > 0) {
      folders = [
        {
          label: "Veículos",
          count: vehicleDocs.length,
          href: hrefFor([VEHICLES_SEGMENT]),
        },
      ];
    }
  } else if (segments[0] === VEHICLES_SEGMENT && segments.length === 1) {
    // Vehicles level — one folder per vehicle.
    crumbs.push({ label: "Veículos" });
    const byVehicle = new Map<string, number>();
    for (const d of vehicleDocs) {
      byVehicle.set(d.ownerId, (byVehicle.get(d.ownerId) ?? 0) + 1);
    }
    folders = [...byVehicle.entries()]
      .map(([id, count]) => ({
        label: vehicleName.get(id) ?? id,
        count,
        href: hrefFor([VEHICLES_SEGMENT, id]),
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
  } else if (segments[0] === VEHICLES_SEGMENT && segments.length === 2) {
    // A vehicle — one folder per document type.
    const vehicleId = segments[1];
    crumbs.push({ label: "Veículos", href: hrefFor([VEHICLES_SEGMENT]) });
    crumbs.push({ label: vehicleName.get(vehicleId) ?? vehicleId });
    const owned = vehicleDocs.filter((d) => d.ownerId === vehicleId);
    const byCat = new Map<string, { name: string; count: number }>();
    for (const d of owned) {
      const slug = catSlug(d);
      const entry = byCat.get(slug) ?? { name: catName(d), count: 0 };
      entry.count++;
      byCat.set(slug, entry);
    }
    folders = [...byCat.entries()]
      .map(([slug, { name, count }]) => ({
        label: name,
        count,
        href: hrefFor([VEHICLES_SEGMENT, vehicleId, slug]),
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
  } else if (segments[0] === VEHICLES_SEGMENT && segments.length === 3) {
    // A document type inside a vehicle — the files.
    const [, vehicleId, slug] = segments;
    files = vehicleDocs.filter(
      (d) => d.ownerId === vehicleId && catSlug(d) === slug,
    );
    const name = files[0] ? catName(files[0]) : slug;
    crumbs.push({ label: "Veículos", href: hrefFor([VEHICLES_SEGMENT]) });
    crumbs.push({
      label: vehicleName.get(vehicleId) ?? vehicleId,
      href: hrefFor([VEHICLES_SEGMENT, vehicleId]),
    });
    crumbs.push({ label: name });
  }

  // Categories offered when editing a document's type (vehicle scope).
  const editCategories =
    files.length > 0
      ? await container.documentCategories.listForOwner("VEHICLE")
      : [];
  const ownerIdForFiles = segments[1];

  const empty = folders.length === 0 && files.length === 0;

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <h1 className="text-2xl font-bold">Documentos</h1>
        <Breadcrumbs items={crumbs} />
      </div>

      <Card className="divide-y divide-border overflow-hidden">
        {empty ? (
          <p className="p-6 text-sm text-muted-foreground">Pasta vazia.</p>
        ) : (
          <>
            {folders.map((folder) => (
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
            ))}

            {files.map((doc) => (
              <div
                key={doc.id}
                className="flex items-center gap-3 px-4 py-3 hover:bg-muted/50"
              >
                <FileText className="h-5 w-5 shrink-0 text-muted-foreground" />
                <span className="flex-1 truncate font-medium">
                  {doc.filename}
                </span>
                <span className="hidden text-xs text-muted-foreground sm:inline">
                  {formatBytes(doc.size)}
                </span>
                <span className="hidden text-xs text-muted-foreground sm:inline">
                  {doc.createdAt.toLocaleDateString("pt-BR")}
                </span>
                <div className="flex items-center gap-1">
                  <FileViewDownload url={doc.url} filename={doc.filename} />
                  <EditDocumentDialog
                    documentId={doc.id}
                    ownerType="VEHICLE"
                    ownerId={ownerIdForFiles}
                    currentCategoryId={doc.category?.id}
                    categories={editCategories}
                  />
                  <DeleteDocumentButton
                    documentId={doc.id}
                    ownerType="VEHICLE"
                    ownerId={ownerIdForFiles}
                  />
                </div>
              </div>
            ))}
          </>
        )}
      </Card>
    </div>
  );
}
