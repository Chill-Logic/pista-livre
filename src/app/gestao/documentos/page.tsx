import Link from "next/link";
import { FileText, Folder } from "lucide-react";
import { Button } from "@/components/atoms/button";
import { Input } from "@/components/atoms/input";
import { Card } from "@/components/atoms/card";
import { Breadcrumbs, type Crumb } from "@/components/molecules/breadcrumbs";
import { DocumentsList } from "@/components/organisms/documents-list";
import { FileViewDownload } from "@/components/molecules/file-view-download";
import { RenameDocumentButton } from "@/components/molecules/rename-document-button";
import { lendersLabel } from "@/core/debts/debt.entity";
import { customerDebtOriginLabel } from "@/lib/labels";
import { container } from "@/infra/container";
import { formatCalendarDate, formatCurrency, formatDate } from "@/lib/format";
import {
  DOCUMENT_OWNER_LABELS,
  leadActivityTypeLabel,
  paymentPurposeLabel,
} from "@/lib/labels";
import {
  DOCUMENT_OWNER_TYPES,
  type Document,
  type DocumentOwnerType,
} from "@/core/documents/document.entity";
import { proposalRecipientName } from "@/core/proposals/proposal.entity";

/** Tipos de dono que agrupam sob um "pai" (o veículo da vistoria, o lead da
 *  atividade) — ganham um nível extra na árvore. */
type ParentOwnerType = Extract<DocumentOwnerType, "VEHICLE" | "LEAD">;

interface OwnerConfig {
  /** Segmento de URL (em português, como o resto de /gestao). */
  seg: string;
  /** Pai sob o qual as entidades deste tipo agrupam (undefined = raiz). */
  parent?: ParentOwnerType;
}

/**
 * Onde cada tipo de dono vive no navegador de pastas. `Record` EXAUSTIVO sobre
 * `DocumentOwnerType` de propósito: um tipo novo no domínio não compila até
 * entrar aqui — foi uma lista solta que deixou COMPANY/LEAD/LEAD_ACTIVITY
 * invisíveis nesta tela mesmo já tendo arquivos.
 */
const OWNER_CONFIG: Record<DocumentOwnerType, OwnerConfig> = {
  VEHICLE: { seg: "veiculos" },
  CUSTOMER: { seg: "clientes" },
  RENTAL: { seg: "locacoes" },
  INSPECTION: { seg: "vistorias", parent: "VEHICLE" },
  MAINTENANCE: { seg: "manutencoes", parent: "VEHICLE" },
  SUPPLIER: { seg: "fornecedores" },
  COMPANY: { seg: "empresa" },
  LEAD: { seg: "leads" },
  LEAD_ACTIVITY: { seg: "atividades-de-lead", parent: "LEAD" },
  PROPOSAL: { seg: "propostas" },
  REIMBURSEMENT: { seg: "reembolsos" },
  PAYMENT: { seg: "pagamentos" },
  DEBT: { seg: "dividas" },
  DEBT_PAYMENT: { seg: "pagamentos-de-divida" },
  CUSTOMER_DEBT: { seg: "debitos-de-cliente" },
};

// A ordem das pastas segue a do domínio (DOCUMENT_OWNER_TYPES).
const OWNERS = DOCUMENT_OWNER_TYPES.map((ownerType) => ({
  ownerType,
  label: DOCUMENT_OWNER_LABELS[ownerType],
  ...OWNER_CONFIG[ownerType],
}));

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
  const [
    customers,
    rentals,
    inspections,
    maintenances,
    suppliers,
    company,
    activities,
    proposals,
    reimbursements,
    payments,
    debts,
    debtPayments,
    customerDebts,
  ] = await Promise.all([
      container.customers.byIds(idsOf("CUSTOMER")),
      container.rentals.byIds(idsOf("RENTAL")),
      container.inspections.byIds(idsOf("INSPECTION")),
      container.maintenances.byIds(idsOf("MAINTENANCE")),
      container.suppliers.list(),
      // Só busca a empresa se houver documento dela (getCurrent lança sem seed).
      idsOf("COMPANY").length ? container.company.getCurrent() : null,
      container.crm.activitiesByIds(idsOf("LEAD_ACTIVITY")),
      // Só a proposta AVULSA é dona do próprio PDF (a de lead fica sob o lead).
      container.proposals.byIds(idsOf("PROPOSAL")),
      container.reimbursements.byIds(idsOf("REIMBURSEMENT")),
      container.billing.paymentsByIds(idsOf("PAYMENT")),
      container.debts.byIds(idsOf("DEBT")),
      container.debts.paymentsByIds(idsOf("DEBT_PAYMENT")),
      container.customerDebts.byIds(idsOf("CUSTOMER_DEBT")),
    ]);

  // Veículos e leads num fetch só cada: os que são donos diretos MAIS os que
  // aparecem como pai de um tipo aninhado (vistoria/manutenção → veículo,
  // atividade → lead).
  const [vehicles, leads] = await Promise.all([
    container.vehicles.byIds([
      ...new Set([
        ...idsOf("VEHICLE"),
        ...inspections.map((i) => i.vehicleId),
        ...maintenances.map((m) => m.vehicleId),
      ]),
    ]),
    container.crm.leadsByIds([
      ...new Set([...idsOf("LEAD"), ...activities.map((a) => a.leadId)]),
    ]),
  ]);

  const nameByType: Record<string, Map<string, string>> = {
    VEHICLE: new Map(
      vehicles.map((v) => [v.id, `${v.brand.name} ${v.model.name} · ${v.plate}`]),
    ),
    CUSTOMER: new Map(customers.map((c) => [c.id, c.name])),
    RENTAL: new Map(rentals.map((r) => [r.id, `${r.code} · ${r.customer.name}`])),
    SUPPLIER: new Map(suppliers.map((s) => [s.id, s.name])),
    COMPANY: new Map(company ? [[company.id, company.tradeName]] : []),
    LEAD: new Map(leads.map((l) => [l.id, l.name])),
    PROPOSAL: new Map(
      proposals.map((p) => [
        p.id,
        `${proposalRecipientName(p)} · ${formatDate(p.createdAt)}`,
      ]),
    ),
    REIMBURSEMENT: new Map(
      reimbursements.map((r) => [
        r.id,
        `${r.customerName ?? "Cliente"} · ${formatCurrency(r.amount)} · ${formatDate(r.createdAt)}`,
      ]),
    ),
    PAYMENT: new Map(
      payments.map((p) => [
        p.id,
        `${formatCurrency(p.amount)} · ${paymentPurposeLabel(p.purpose)}${
          p.dueDate ? ` · venc. ${formatCalendarDate(p.dueDate)}` : ""
        }`,
      ]),
    ),
    // Empréstimo que a empresa tomou: o credor identifica a pasta.
    DEBT: new Map(
      debts.map((d) => [
        d.id,
        `${lendersLabel(d.lenders)} · ${formatCurrency(d.principal)} · ${formatCalendarDate(d.borrowedAt)}`,
      ]),
    ),
    // Débito DO cliente: origem, valor e o dia do fato identificam a pasta.
    CUSTOMER_DEBT: new Map(
      customerDebts.map((d) => [
        d.id,
        `${customerDebtOriginLabel(d.origin)} · ${formatCurrency(d.amount)} · ${formatCalendarDate(d.incurredAt)}`,
      ]),
    ),
    // Pagamento de dívida NOSSA: o credor é quem identifica a pasta.
    DEBT_PAYMENT: new Map(
      debtPayments.map((p) => [
        p.id,
        `${formatCurrency(p.amount)} · ${p.lenderName} · ${formatCalendarDate(p.paidAt)}`,
      ]),
    ),
  };
  const ownerName = (t: string, id: string) => nameByType[t]?.get(id) ?? id;
  const parentName = (t: ParentOwnerType, id: string) =>
    nameByType[t]?.get(id) ?? (t === "VEHICLE" ? "Veículo" : "Lead");

  // Tipos aninhados: a entidade em si é um "evento" sob o pai (uma vistoria do
  // veículo, uma atividade do lead) — assim o pai não se repete uma vez por evento.
  const eventParent = new Map<string, string>();
  const eventLabel = new Map<string, string>();
  const eventDate = new Map<string, Date>(); // for chronological ordering
  for (const i of inspections) {
    eventParent.set(i.id, i.vehicleId);
    eventLabel.set(i.id, `Vistoria ${formatDate(i.createdAt)}`);
    eventDate.set(i.id, i.createdAt);
  }
  for (const m of maintenances) {
    eventParent.set(m.id, m.vehicleId);
    eventLabel.set(m.id, `Manutenção ${formatDate(m.performedAt)}`);
    eventDate.set(m.id, m.performedAt);
  }
  for (const a of activities) {
    eventParent.set(a.id, a.leadId);
    eventLabel.set(
      a.id,
      `${leadActivityTypeLabel(a.type)} · ${formatDate(a.createdAt)}`,
    );
    eventDate.set(a.id, a.createdAt);
  }
  // Nome legível de um evento aninhado ("Honda Pop · CBA1A23 · Vistoria 12/09"),
  // usado na busca cross-type. Os tipos saem do registro, não de uma lista solta.
  for (const o of OWNERS) {
    if (!o.parent) continue;
    const parent = o.parent;
    nameByType[o.ownerType] = new Map(
      idsOf(o.ownerType).map((id) => [
        id,
        `${parentName(parent, eventParent.get(id) ?? "")} · ${eventLabel.get(id) ?? id}`,
      ]),
    );
  }

  const catSlug = (d: Document) => d.category?.slug ?? UNCATEGORISED.slug;
  const catName = (d: Document) => d.category?.name ?? UNCATEGORISED.name;

  // Where a document lives (label + link to its folder) — for search results.
  const locate = (d: Document) => {
    const o = OWNERS.find((x) => x.ownerType === d.ownerType);
    const seg = o?.seg ?? d.ownerType.toLowerCase();
    if (o?.parent) {
      const pid = eventParent.get(d.ownerId) ?? "?";
      return {
        location: `${o.label} › ${parentName(o.parent, pid)} › ${eventLabel.get(d.ownerId) ?? ""} › ${catName(d)}`,
        href: hrefFor([seg, pid, d.ownerId, catSlug(d)]),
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
  const parent = owner?.parent;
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
  } else if (owner && !parent) {
    // Owner na raiz: dono → categoria → arquivos (3 níveis).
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
  } else if (owner && parent) {
    // Owner aninhado: pai → evento → categoria → arquivos (4 níveis).
    if (segments.length === 1) {
      crumbs.push({ label: owner.label });
      const byParent = new Map<string, number>();
      for (const d of ownerDocs) {
        const pid = eventParent.get(d.ownerId) ?? "?";
        byParent.set(pid, (byParent.get(pid) ?? 0) + 1);
      }
      folders = [...byParent.entries()]
        .map(([pid, count]) => ({
          label: parentName(parent, pid),
          count,
          href: hrefFor([owner.seg, pid]),
        }))
        .sort((a, b) => a.label.localeCompare(b.label));
    } else if (segments.length === 2) {
      const parentId = segments[1];
      crumbs.push({ label: owner.label, href: hrefFor([owner.seg]) });
      crumbs.push({ label: parentName(parent, parentId) });
      const byEvent = new Map<string, number>();
      for (const d of ownerDocs) {
        if (eventParent.get(d.ownerId) !== parentId) continue;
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
          href: hrefFor([owner.seg, parentId, eid]),
        }));
    } else if (segments.length === 3) {
      const [, parentId, eventId] = segments;
      crumbs.push({ label: owner.label, href: hrefFor([owner.seg]) });
      crumbs.push({
        label: parentName(parent, parentId),
        href: hrefFor([owner.seg, parentId]),
      });
      crumbs.push({ label: eventLabel.get(eventId) ?? eventId });
      folders = categoryFolders(
        ownerDocs.filter((d) => d.ownerId === eventId),
        [owner.seg, parentId, eventId],
      );
    } else if (segments.length === 4) {
      const [, parentId, eventId, slug] = segments;
      files = ownerDocs.filter(
        (d) => d.ownerId === eventId && catSlug(d) === slug,
      );
      filesOwnerId = eventId;
      crumbs.push({ label: owner.label, href: hrefFor([owner.seg]) });
      crumbs.push({
        label: parentName(parent, parentId),
        href: hrefFor([owner.seg, parentId]),
      });
      crumbs.push({
        label: eventLabel.get(eventId) ?? eventId,
        href: hrefFor([owner.seg, parentId, eventId]),
      });
      crumbs.push({ label: files[0] ? catName(files[0]) : slug });
    }
  }

  // Pedidos de assinatura dos arquivos desta pasta: a lista os marca e bloqueia
  // a exclusão (a FK do pedido é CASCADE).
  const signatures = files.length
    ? (await container.signatureRequests.byDocumentIds(files.map((f) => f.id))).map(
        (r) => ({ documentId: r.documentId, requestId: r.id, status: r.status }),
      )
    : [];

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
          signatures={signatures}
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
