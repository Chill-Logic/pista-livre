import { lendersLabel } from "@/core/debts/debt.entity";
import {
  DOCUMENT_OWNER_TYPES,
  type Document,
  type DocumentOwnerType,
} from "@/core/documents/document.entity";
import { proposalRecipientName } from "@/core/proposals/proposal.entity";
import { container } from "@/infra/container";
import { formatCalendarDate, formatCurrency, formatDate } from "@/lib/format";
import {
  customerDebtOriginLabel,
  DOCUMENT_OWNER_LABELS,
  leadActivityTypeLabel,
  paymentPurposeLabel,
} from "@/lib/labels";

/**
 * The gestão's document folder browser as data — the same tree as
 * `/gestao/documentos` (owner type → owner → category → files; inspections,
 * maintenances and lead activities nest one level deeper under their vehicle /
 * lead as an "event"). Folders are addressed by `path` (slash-separated
 * segments, the page's `?p=`), so the SPA can deep-link the same way.
 *
 * Mirrors the Next page's logic (which stays untouched while both fronts live);
 * when the old page goes away, this is the only copy.
 */

type ParentOwnerType = Extract<DocumentOwnerType, "VEHICLE" | "LEAD">;

interface OwnerConfig {
  seg: string;
  parent?: ParentOwnerType;
}

// Exhaustive on purpose: a new owner type doesn't compile until it's placed.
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
  EXPENSE: { seg: "despesas" },
  PARTNER_CONTRACT: { seg: "contratos-de-parceiro" },
  AI_ATTACHMENT: { seg: "anexos-da-ia" },
  USER: { seg: "usuarios" },
  PARTNER: { seg: "parceiros" },
  NOTE: { seg: "notas" },
  MAINTENANCE_REQUEST: { seg: "pedidos-de-manutencao", parent: "VEHICLE" },
  SUPPORT_TICKET: { seg: "atendimentos" },
  PARTNER_PAYOUT_PAYMENT: { seg: "repasses-a-parceiros" },
  PARTNER_EXPENSE: { seg: "despesas-de-parceiros" },
};

const OWNERS = DOCUMENT_OWNER_TYPES.map((ownerType) => ({
  ownerType,
  label: DOCUMENT_OWNER_LABELS[ownerType],
  ...OWNER_CONFIG[ownerType],
}));

const UNCATEGORISED = { slug: "sem-categoria", name: "Sem categoria" };

export interface TreeCrumb {
  label: string;
  /** null = the current folder (not a link). */
  path: string | null;
}

export interface TreeFolder {
  label: string;
  count: number;
  path: string;
}

export interface DocumentTree {
  path: string;
  breadcrumbs: TreeCrumb[];
  folders: TreeFolder[];
  /** Filled only at a category folder (the leaf). */
  files: Document[];
  /** The real owner of `files` (an event id for nested types). */
  owner: { type: DocumentOwnerType; id: string } | null;
}

export interface DocumentSearchHit {
  document: Document;
  /** "Veículos › Honda Pop · CBA1A23 › CRLV" */
  location: string;
  /** Folder that holds it. */
  path: string;
}

const join = (segments: string[]) => segments.join("/");

/** Loads every document + the names its folders show. */
async function loadIndex() {
  const docs = await container.documents.listAll();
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
    expenses,
    notes,
  ] = await Promise.all([
    container.customers.byIds(idsOf("CUSTOMER")),
    container.rentals.byIds(idsOf("RENTAL")),
    container.inspections.byIds(idsOf("INSPECTION")),
    container.maintenances.byIds(idsOf("MAINTENANCE")),
    container.suppliers.list(),
    idsOf("COMPANY").length ? container.company.getCurrent() : null,
    container.crm.activitiesByIds(idsOf("LEAD_ACTIVITY")),
    container.proposals.byIds(idsOf("PROPOSAL")),
    container.reimbursements.byIds(idsOf("REIMBURSEMENT")),
    container.billing.paymentsByIds(idsOf("PAYMENT")),
    container.debts.byIds(idsOf("DEBT")),
    container.debts.paymentsByIds(idsOf("DEBT_PAYMENT")),
    container.customerDebts.byIds(idsOf("CUSTOMER_DEBT")),
    container.expenses.byIds(idsOf("EXPENSE")),
    container.notes.byIds(idsOf("NOTE")),
  ]);
  const partnerContracts = idsOf("PARTNER_CONTRACT").length
    ? await Promise.all([container.partners.listContracts(), container.partners.list()])
    : null;
  const [users, partners] = await Promise.all([
    idsOf("USER").length ? container.users.list() : [],
    idsOf("PARTNER").length ? container.partners.list() : [],
  ]);
  const requestIds = idsOf("MAINTENANCE_REQUEST");
  const maintenanceRequests = requestIds.length
    ? (await Promise.all(requestIds.map((id) => container.maintenanceRequests.getById(id).catch(() => null)))).filter(
        (r): r is NonNullable<typeof r> => r !== null,
      )
    : [];
  const [vehicles, leads] = await Promise.all([
    container.vehicles.byIds([
      ...new Set([
        ...idsOf("VEHICLE"),
        ...inspections.map((i) => i.vehicleId),
        ...maintenances.map((m) => m.vehicleId),
        ...maintenanceRequests.map((r) => r.vehicleId),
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
    USER: new Map(users.map((u) => [u.id, u.name])),
    PARTNER: new Map(partners.map((p) => [p.id, p.name])),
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
    DEBT: new Map(
      debts.map((d) => [
        d.id,
        `${lendersLabel(d.lenders)} · ${formatCurrency(d.principal)} · ${formatCalendarDate(d.borrowedAt)}`,
      ]),
    ),
    CUSTOMER_DEBT: new Map(
      customerDebts.map((d) => [
        d.id,
        `${customerDebtOriginLabel(d.origin)} · ${formatCurrency(d.amount)} · ${formatCalendarDate(d.incurredAt)}`,
      ]),
    ),
    EXPENSE: new Map(
      expenses.map((e) => [
        e.id,
        `${e.supplierName ?? e.description ?? "Despesa"}${e.vehicle ? ` · ${e.vehicle.plate}` : ""} · ${String(e.competence.getUTCMonth() + 1).padStart(2, "0")}/${e.competence.getUTCFullYear()}`,
      ]),
    ),
    PARTNER_CONTRACT: new Map(
      partnerContracts
        ? partnerContracts[0].map((c) => [
            c.id,
            `${c.code} · ${partnerContracts[1].find((p) => p.id === c.partnerId)?.name ?? "Parceiro"}`,
          ])
        : [],
    ),
    DEBT_PAYMENT: new Map(
      debtPayments.map((p) => [
        p.id,
        `${formatCurrency(p.amount)} · ${p.lenderName} · ${formatCalendarDate(p.paidAt)}`,
      ]),
    ),
  };
  nameByType.NOTE = new Map(
    notes.map((n) => [
      n.id,
      `${n.title || n.body.trim().split("\n")[0].slice(0, 60) || "Nota"} · ${formatDate(n.createdAt)}`,
    ]),
  );
  const ownerName = (t: string, id: string) => nameByType[t]?.get(id) ?? id;
  const parentName = (t: ParentOwnerType, id: string) =>
    nameByType[t]?.get(id) ?? (t === "VEHICLE" ? "Veículo" : "Lead");

  const eventParent = new Map<string, string>();
  const eventLabel = new Map<string, string>();
  const eventDate = new Map<string, Date>();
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
  for (const r of maintenanceRequests) {
    eventParent.set(r.id, r.vehicleId);
    eventLabel.set(r.id, `Pedido de manutenção ${formatDate(r.createdAt)}`);
    eventDate.set(r.id, r.createdAt);
  }
  for (const a of activities) {
    eventParent.set(a.id, a.leadId);
    eventLabel.set(a.id, `${leadActivityTypeLabel(a.type)} · ${formatDate(a.createdAt)}`);
    eventDate.set(a.id, a.createdAt);
  }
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

  return { docs, ownerName, parentName, eventParent, eventLabel, eventDate };
}

const catSlug = (d: Document) => d.category?.slug ?? UNCATEGORISED.slug;
const catName = (d: Document) => d.category?.name ?? UNCATEGORISED.name;

/** Cross-type search by file name, owner name or category (≤ 100 hits). */
export async function searchDocuments(query: string): Promise<DocumentSearchHit[]> {
  const { docs, ownerName, parentName, eventParent, eventLabel } = await loadIndex();
  const needle = query.toLowerCase();
  return docs
    .filter((d) =>
      `${d.filename} ${ownerName(d.ownerType, d.ownerId)} ${d.category?.name ?? ""}`
        .toLowerCase()
        .includes(needle),
    )
    .slice(0, 100)
    .map((d) => {
      const o = OWNERS.find((x) => x.ownerType === d.ownerType);
      const seg = o?.seg ?? d.ownerType.toLowerCase();
      if (o?.parent) {
        const pid = eventParent.get(d.ownerId) ?? "?";
        return {
          document: d,
          location: `${o.label} › ${parentName(o.parent, pid)} › ${eventLabel.get(d.ownerId) ?? ""} › ${catName(d)}`,
          path: join([seg, pid, d.ownerId, catSlug(d)]),
        };
      }
      return {
        document: d,
        location: `${o?.label ?? d.ownerType} › ${ownerName(d.ownerType, d.ownerId)} › ${catName(d)}`,
        path: join([seg, d.ownerId, catSlug(d)]),
      };
    });
}

/** The folder at `path` ("" = root). Unknown paths come back empty. */
export async function documentTree(path: string): Promise<DocumentTree> {
  const segments = path.split("/").filter(Boolean);
  const { docs, ownerName, parentName, eventParent, eventLabel, eventDate } =
    await loadIndex();

  const crumbs: TreeCrumb[] = [{ label: "Documentos", path: "" }];
  let folders: TreeFolder[] = [];
  let files: Document[] = [];
  let owner: DocumentTree["owner"] = null;

  const def = OWNERS.find((o) => o.seg === segments[0]);
  const parent = def?.parent;
  const ownerDocs = def ? docs.filter((d) => d.ownerType === def.ownerType) : [];

  const categoryFolders = (owned: Document[], prefix: string[]): TreeFolder[] => {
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
        path: join([...prefix, slug]),
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
  };

  if (segments.length === 0) {
    crumbs[0] = { label: "Documentos", path: null };
    folders = OWNERS.map((o) => ({
      o,
      count: docs.filter((d) => d.ownerType === o.ownerType).length,
    }))
      .filter((x) => x.count > 0)
      .map(({ o, count }) => ({ label: o.label, count, path: o.seg }));
  } else if (def && !parent) {
    if (segments.length === 1) {
      crumbs.push({ label: def.label, path: null });
      const byOwner = new Map<string, number>();
      for (const d of ownerDocs) byOwner.set(d.ownerId, (byOwner.get(d.ownerId) ?? 0) + 1);
      folders = [...byOwner.entries()]
        .map(([id, count]) => ({
          label: ownerName(def.ownerType, id),
          count,
          path: join([def.seg, id]),
        }))
        .sort((a, b) => a.label.localeCompare(b.label));
    } else if (segments.length === 2) {
      const ownerId = segments[1];
      crumbs.push({ label: def.label, path: def.seg });
      crumbs.push({ label: ownerName(def.ownerType, ownerId), path: null });
      folders = categoryFolders(
        ownerDocs.filter((d) => d.ownerId === ownerId),
        [def.seg, ownerId],
      );
    } else if (segments.length === 3) {
      const [, ownerId, slug] = segments;
      files = ownerDocs.filter((d) => d.ownerId === ownerId && catSlug(d) === slug);
      owner = { type: def.ownerType, id: ownerId };
      crumbs.push({ label: def.label, path: def.seg });
      crumbs.push({ label: ownerName(def.ownerType, ownerId), path: join([def.seg, ownerId]) });
      crumbs.push({ label: files[0] ? catName(files[0]) : slug, path: null });
    }
  } else if (def && parent) {
    if (segments.length === 1) {
      crumbs.push({ label: def.label, path: null });
      const byParent = new Map<string, number>();
      for (const d of ownerDocs) {
        const pid = eventParent.get(d.ownerId) ?? "?";
        byParent.set(pid, (byParent.get(pid) ?? 0) + 1);
      }
      folders = [...byParent.entries()]
        .map(([pid, count]) => ({
          label: parentName(parent, pid),
          count,
          path: join([def.seg, pid]),
        }))
        .sort((a, b) => a.label.localeCompare(b.label));
    } else if (segments.length === 2) {
      const parentId = segments[1];
      crumbs.push({ label: def.label, path: def.seg });
      crumbs.push({ label: parentName(parent, parentId), path: null });
      const byEvent = new Map<string, number>();
      for (const d of ownerDocs) {
        if (eventParent.get(d.ownerId) !== parentId) continue;
        byEvent.set(d.ownerId, (byEvent.get(d.ownerId) ?? 0) + 1);
      }
      folders = [...byEvent.entries()]
        // Newest first by the event's real date (not the formatted label).
        .sort(
          ([a], [b]) =>
            (eventDate.get(b)?.getTime() ?? 0) - (eventDate.get(a)?.getTime() ?? 0),
        )
        .map(([eid, count]) => ({
          label: eventLabel.get(eid) ?? eid,
          count,
          path: join([def.seg, parentId, eid]),
        }));
    } else if (segments.length === 3) {
      const [, parentId, eventId] = segments;
      crumbs.push({ label: def.label, path: def.seg });
      crumbs.push({ label: parentName(parent, parentId), path: join([def.seg, parentId]) });
      crumbs.push({ label: eventLabel.get(eventId) ?? eventId, path: null });
      folders = categoryFolders(
        ownerDocs.filter((d) => d.ownerId === eventId),
        [def.seg, parentId, eventId],
      );
    } else if (segments.length === 4) {
      const [, parentId, eventId, slug] = segments;
      files = ownerDocs.filter((d) => d.ownerId === eventId && catSlug(d) === slug);
      owner = { type: def.ownerType, id: eventId };
      crumbs.push({ label: def.label, path: def.seg });
      crumbs.push({ label: parentName(parent, parentId), path: join([def.seg, parentId]) });
      crumbs.push({
        label: eventLabel.get(eventId) ?? eventId,
        path: join([def.seg, parentId, eventId]),
      });
      crumbs.push({ label: files[0] ? catName(files[0]) : slug, path: null });
    }
  }

  return { path: join(segments), breadcrumbs: crumbs, folders, files, owner };
}
