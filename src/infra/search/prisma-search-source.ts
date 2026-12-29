import type { PrismaClient } from "@prisma/client";
import { isLiveRental, isPreHandoverRental } from "@/core/rentals/rental-status-sets";
import { isChargeOverdue, isPaymentOpen } from "@/core/payments/overdue";
import type { SearchDetail, SearchEntry } from "@/core/search/search-entry";
import type { SearchSource } from "@/core/search/search.ports";
import { phoneKeywords, plateKeywords } from "@/core/search/search-text";
import { calendarPartsInBrasilia } from "@/core/shared/date";
import {
  customerDebtOriginLabel,
  customerStatusLabel,
  debtKindLabel,
  documentOwnerLabel,
  EXPENSE_STATUS_LABELS,
  inspectionActorLabel,
  leadStatusLabel,
  MAINTENANCE_REQUEST_STATUS_LABELS,
  maintenanceServiceLabel,
  maintenanceTypeLabel,
  paymentPurposeLabel,
  paymentStatusLabel,
  proposalStatusLabel,
  ratePeriodSuffix,
  rentalStatusLabel,
  supplierScopeLabel,
  vehicleStatusLabel,
} from "@/lib/labels";

/**
 * Projects the real tables into search entries — the ONLY place that decides
 * what is findable. Small, explicit projections: name, plate, code, phone,
 * e-mail, values and dates. Encrypted PII (CPF, RG, CNH, address, pix keys)
 * never comes in; the CPF is found through its blind index instead.
 * Loads everything (a few thousand rows here); if it ever grows past that,
 * this is the place to go incremental by `updatedAt`.
 */

type Num = { toNumber(): number } | number | null | undefined;
const num = (v: Num): number | null => (v == null ? null : typeof v === "number" ? v : v.toNumber());
const money = (v: number) =>
  `R$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** Calendar date (midnight UTC) → YYYY-MM-DD. */
const calDay = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
/** Timestamp → the day it was in Brasília. */
const tsDay = (d: Date | null | undefined) => {
  if (!d) return null;
  const p = calendarPartsInBrasilia(d);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
};
const br = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : null);
const plateText = (p: string) => (p.length === 7 ? `${p.slice(0, 3)}-${p.slice(3)}` : p);
const join = (parts: (string | null | undefined | false)[], sep = " · ") =>
  parts.filter((p): p is string => Boolean(p && p.trim())).join(sep) || null;
const words = (parts: (string | null | undefined)[]) =>
  [...new Set(parts.filter((p): p is string => Boolean(p)).map((p) => p.toLowerCase()))].join(" ") || null;
const details = (pairs: [string, string | null | undefined][]): SearchDetail[] =>
  pairs.filter((p): p is [string, string] => Boolean(p[1])).map(([label, value]) => ({ label, value }));
const dates = (...ds: (string | null)[]) => [...new Set(ds.filter((d): d is string => Boolean(d)))];
const amounts = (...vs: (number | null)[]) => [...new Set(vs.filter((v): v is number => v != null && v > 0))];

/** Kinds whose PDFs may carry customer PII (CNH, address, contract): never extracted. */
const SKIP_OWNERS = new Set(["AI_ATTACHMENT"]);

export class PrismaSearchSource implements SearchSource {
  constructor(private readonly prisma: PrismaClient) {}

  async loadAll(): Promise<SearchEntry[]> {
    return this.load(null);
  }

  /**
   * Only what changed since `since` (updatedAt) and the records that SHOW it
   * (a rental shows its customer's name and plate; a vehicle, who rents it…),
   * plus the keys of every record that still exists (to drop deleted ones).
   * Null = too much changed: do the full sync instead.
   */
  async loadChanged(since: Date): Promise<{ entries: SearchEntry[]; existing: Set<string> } | null> {
    const entries = await this.load(since);
    if (!entries) return null;
    return { entries, existing: await this.existingKeys() };
  }

  /** `type:id` of every record that can be in the index. */
  private async existingKeys(): Promise<Set<string>> {
    const db = this.prisma;
    const id = { select: { id: true } } as const;
    const lists = await Promise.all([
      db.customer.findMany(id).then((r) => ["customer", r] as const),
      db.vehicle.findMany(id).then((r) => ["vehicle", r] as const),
      db.rental.findMany(id).then((r) => ["rental", r] as const),
      db.payment.findMany(id).then((r) => ["payment", r] as const),
      db.maintenance.findMany(id).then((r) => ["maintenance", r] as const),
      db.maintenanceRequest.findMany(id).then((r) => ["maintenanceRequest", r] as const),
      db.customerDebt.findMany(id).then((r) => ["customerDebt", r] as const),
      db.rentReceipt.findMany(id).then((r) => ["receipt", r] as const),
      db.lead.findMany(id).then((r) => ["lead", r] as const),
      db.proposal.findMany(id).then((r) => ["proposal", r] as const),
      db.document.findMany({ where: { ownerType: { notIn: [...SKIP_OWNERS] as never }, quarantinedAt: null }, select: { id: true } }).then((r) => ["document", r] as const),
      db.inspection.findMany(id).then((r) => ["inspection", r] as const),
      db.debt.findMany(id).then((r) => ["debt", r] as const),
      db.expense.findMany(id).then((r) => ["expense", r] as const),
      db.supplier.findMany(id).then((r) => ["supplier", r] as const),
      db.partner.findMany(id).then((r) => ["partner", r] as const),
    ]);
    const out = new Set<string>();
    for (const [type, rows] of lists) for (const r of rows) out.add(`${type}:${r.id}`);
    return out;
  }

  /** since = null: everything. Otherwise only what changed (and what shows it), or null if too much. */
  private async load(since: Date | null): Promise<SearchEntry[]>;
  private async load(since: Date): Promise<SearchEntry[] | null>;
  private async load(since: Date | null): Promise<SearchEntry[] | null> {
    const db = this.prisma;
    const todayParts = calendarPartsInBrasilia();

    // The small tables other entries read names from: always whole.
    const [customers, vehicles, rentals, leads, suppliers, partners] = await Promise.all([
      db.customer.findMany({ select: { id: true, companyId: true, name: true, email: true, phone: true, status: true, isTest: true, profession: true, createdAt: true, updatedAt: true } }),
      db.vehicle.findMany({ select: { id: true, companyId: true, plate: true, year: true, color: true, status: true, chassis: true, renavam: true, createdAt: true, updatedAt: true, model: { select: { name: true, updatedAt: true, brand: { select: { name: true, updatedAt: true } } } } } }),
      db.rental.findMany({ select: { id: true, companyId: true, code: true, customerId: true, vehicleId: true, startDate: true, endDate: true, rate: true, ratePeriod: true, status: true, notes: true, source: true, updatedAt: true } }),
      db.lead.findMany({ select: { id: true, companyId: true, name: true, phone: true, email: true, status: true, desiredVehicle: true, notes: true, lostReason: true, isTest: true, createdAt: true, updatedAt: true, desiredModel: { select: { name: true } } } }),
      db.supplier.findMany({ select: { id: true, companyId: true, name: true, scope: true, monthlyAmount: true, active: true, updatedAt: true } }),
      db.partner.findMany({ select: { id: true, companyId: true, name: true, tradeName: true, email: true, phone: true, active: true, updatedAt: true } }),
    ]);

    const scope = since ? changeScope(since, { customers, vehicles, rentals, leads, suppliers, partners }) : null;
    if (scope && scope.size > MAX_SCOPED_IDS) return null;
    const ch = { updatedAt: { gt: since ?? new Date(0) } };
    const ids = (set: Set<string> | undefined) => ({ in: [...(set ?? [])] });

    const [
      payments, maintenances, customerDebts, receipts,
      proposals, documents, inspections, debts, expenses,
      maintenanceRequests,
    ] = await Promise.all([
      db.payment.findMany({
        where: scope ? { OR: [ch, { rentalId: ids(scope.rental) }, { customerId: ids(scope.customer) }] } : undefined, select: { id: true, companyId: true, rentalId: true, customerId: true, purpose: true, label: true, status: true, amount: true, dueDate: true, referenceDate: true, paidValue: true, paidAt: true, externalId: true, provider: true, method: true } }),
      db.maintenance.findMany({
        where: scope ? { OR: [ch, { vehicleId: ids(scope.vehicle) }, { rentalId: ids(scope.rental) }] } : undefined,
        select: { id: true, companyId: true, vehicleId: true, rentalId: true, type: true, performedAt: true, services: true, serviceDetails: true, cost: true, provider: true, description: true, mileage: true } }),
      db.customerDebt.findMany({
        where: scope ? { OR: [ch, { customerId: ids(scope.customer) }] } : undefined,
        select: { id: true, companyId: true, customerId: true, origin: true, description: true, notes: true, amount: true, incurredAt: true } }),
      db.rentReceipt.findMany({
        where: scope ? { OR: [ch, { rentalId: ids(scope.rental) }] } : undefined,
        select: { id: true, rentalId: true, amount: true, receivedAt: true, notes: true } }),
      db.proposal.findMany({
        where: scope ? { OR: [ch, { leadId: ids(scope.lead) }, { vehicleId: ids(scope.vehicle) }] } : undefined,
        select: { id: true, companyId: true, leadId: true, recipientName: true, recipientPhone: true, recipientEmail: true, status: true, vehicleId: true, createdAt: true } }),
      db.document.findMany({
        // Quarantined files never reach the search (see prisma-document.repository).
        where: scope
          ? {
            quarantinedAt: null,
            OR: [ch, { searchText: { extractedAt: { gt: since as Date } } }, { ownerId: ids(scope.all) }],
          }
          : { quarantinedAt: null },
        select: { id: true, companyId: true, ownerType: true, ownerId: true, filename: true, createdAt: true, category: { select: { name: true } }, searchText: { select: { text: true } } } }),
      db.inspection.findMany({
        where: scope ? { OR: [ch, { vehicleId: ids(scope.vehicle) }, { rentalId: ids(scope.rental) }] } : undefined,
        select: { id: true, companyId: true, vehicleId: true, rentalId: true, type: true, performedBy: true, mileage: true, notes: true, createdAt: true } }),
      db.debt.findMany({
        where: scope ? { OR: [ch, { vehicleId: ids(scope.vehicle) }] } : undefined,
        select: { id: true, companyId: true, kind: true, principal: true, borrowedAt: true, dueDate: true, notes: true, vehicleId: true, lenders: { select: { name: true } } } }),
      db.expense.findMany({
        where: scope ? { OR: [ch, { vehicleId: ids(scope.vehicle) }, { supplierId: ids(scope.supplier) }] } : undefined,
        select: { id: true, companyId: true, supplierId: true, vehicleId: true, competence: true, description: true, amount: true, status: true, paidAt: true, notes: true, supplier: { select: { name: true } } } }),
      db.maintenanceRequest.findMany({
        where: scope
          ? {
            OR: [
              ch,
              { vehicleId: ids(scope.vehicle) },
              { rentalId: ids(scope.rental) },
              { customerId: ids(scope.customer) },
            ],
          }
          : undefined,
        select: { id: true, companyId: true, vehicleId: true, rentalId: true, customerId: true, status: true, description: true, mileage: true, createdAt: true } }),
    ]);

    const customerById = new Map(customers.map((c) => [c.id, c]));
    const vehicleById = new Map(vehicles.map((v) => [v.id, v]));
    const rentalById = new Map(rentals.map((r) => [r.id, r]));
    const leadById = new Map(leads.map((l) => [l.id, l]));
    const vehicleName = (v: (typeof vehicles)[number]) => `${v.model.brand.name} ${v.model.name}`;
    const activeRentalByVehicle = new Map<string, (typeof rentals)[number]>();
    const activeCustomers = new Set<string>();
    for (const r of rentals) {
      if (isLiveRental(r.status)) {
        activeRentalByVehicle.set(r.vehicleId, r);
        activeCustomers.add(r.customerId);
      }
    }

    const out: SearchEntry[] = [];

    for (const r of rentals) {
      const c = customerById.get(r.customerId);
      const v = vehicleById.get(r.vehicleId);
      const rate = num(r.rate);
      const start = calDay(r.startDate);
      out.push({
        entityType: "rental",
        entityId: r.id,
        companyId: r.companyId,
        title: join([r.code, c?.name]) ?? r.code,
        subtitle: join([v && plateText(v.plate), v && vehicleName(v), rentalStatusLabel(r.status), rate != null && `${money(rate)}/${ratePeriodSuffix(r.ratePeriod)}`]),
        body: r.notes,
        keywords: words([r.code, r.code.replace(/^LOC-/, ""), ...plateKeywords(v?.plate)]),
        targetType: "rental",
        targetId: r.id,
        dates: dates(start, calDay(r.endDate)),
        amounts: amounts(rate),
        boost: r.status === "ACTIVE" ? 3 : isPreHandoverRental(r.status) ? 2 : 0,
        occurredAt: r.startDate,
        details: details([
          ["Situação", rentalStatusLabel(r.status)],
          ["Cliente", c?.name],
          ["Veículo", v && `${plateText(v.plate)} · ${vehicleName(v)}`],
          ["Valor", rate != null ? `${money(rate)}/${ratePeriodSuffix(r.ratePeriod)}` : null],
          ["Início", br(start)],
          ["Fim", br(calDay(r.endDate))],
          ["Origem", r.source === "MANUAL" ? "Retroativa" : null],
        ]),
      });
    }

    for (const p of payments) {
      const rental = p.rentalId ? rentalById.get(p.rentalId) : undefined;
      const c = customerById.get(p.customerId ?? "");
      const v = rental ? vehicleById.get(rental.vehicleId) : undefined;
      const amount = num(p.amount);
      const paid = num(p.paidValue);
      const due = calDay(p.dueDate);
      const overdue = isChargeOverdue(p, todayParts);
      const status = overdue ? "Vencida" : paymentStatusLabel(p.status);
      const kind = p.label || paymentPurposeLabel(p.purpose);
      out.push({
        entityType: "payment",
        entityId: p.id,
        companyId: p.companyId,
        title: join([kind, c?.name]) ?? kind,
        subtitle: join([amount != null && money(amount), due && `vence ${br(due)}`, status, rental?.code, v && plateText(v.plate)]),
        body: null,
        keywords: words([p.externalId, rental?.code, ...plateKeywords(v?.plate), p.provider === "manual" ? "fora do asaas manual" : "asaas", p.method?.toLowerCase()]),
        targetType: rental ? "rental" : c ? "customer" : "payment",
        targetId: rental?.id ?? c?.id ?? p.id,
        dates: dates(due, calDay(p.referenceDate), calDay(p.paidAt)),
        amounts: amounts(amount, paid),
        boost: overdue ? 2 : isPaymentOpen(p) ? 1 : 0,
        occurredAt: p.paidAt ?? p.dueDate,
        details: details([
          ["Situação", status],
          ["Valor", amount != null ? money(amount) : null],
          ["Vencimento", br(due)],
          ["Pago", paid != null ? `${money(paid)}${p.paidAt ? ` em ${br(calDay(p.paidAt))}` : ""}` : null],
          ["Cliente", c?.name],
          ["Locação", rental?.code],
          ["Canal", p.provider === "manual" ? "Fora do Asaas" : "Asaas"],
        ]),
      });
    }

    for (const c of customers) {
      const live = activeCustomers.has(c.id);
      out.push({
        entityType: "customer",
        entityId: c.id,
        companyId: c.companyId,
        title: c.isTest ? `${c.name} (teste)` : c.name,
        subtitle: join([c.phone, c.email, customerStatusLabel(c.status)]),
        body: c.profession,
        keywords: words([c.email, ...phoneKeywords(c.phone)]),
        targetType: "customer",
        targetId: c.id,
        dates: [],
        amounts: [],
        boost: c.isTest ? 0 : live ? 2 : 1,
        occurredAt: c.createdAt,
        details: details([
          ["Situação", customerStatusLabel(c.status)],
          ["Telefone", c.phone],
          ["E-mail", c.email],
          ["Locação em andamento", live ? "Sim" : null],
        ]),
      });
    }

    for (const v of vehicles) {
      const rental = activeRentalByVehicle.get(v.id);
      const renter = rental ? customerById.get(rental.customerId) : undefined;
      out.push({
        entityType: "vehicle",
        entityId: v.id,
        companyId: v.companyId,
        title: `${plateText(v.plate)} · ${vehicleName(v)}`,
        subtitle: join([String(v.year), v.color, vehicleStatusLabel(v.status), renter?.name]),
        body: null,
        keywords: words([...plateKeywords(v.plate), v.chassis, v.renavam]),
        targetType: "vehicle",
        targetId: v.id,
        dates: [],
        amounts: [],
        boost: rental ? 1 : 0,
        occurredAt: null,
        details: details([
          ["Situação", vehicleStatusLabel(v.status)],
          ["Modelo", `${vehicleName(v)} ${v.year}`],
          ["Cor", v.color],
          ["Com", renter?.name],
          ["Locação atual", rental?.code],
        ]),
      });
    }

    for (const m of maintenances) {
      const v = vehicleById.get(m.vehicleId);
      const cost = num(m.cost);
      const day = calDay(m.performedAt);
      const specs = m.serviceDetails && typeof m.serviceDetails === "object" ? Object.values(m.serviceDetails as Record<string, unknown>).filter((x) => typeof x === "string") as string[] : [];
      const services = m.services.map(maintenanceServiceLabel);
      out.push({
        entityType: "maintenance",
        entityId: m.id,
        companyId: m.companyId,
        title: join([`Manutenção ${maintenanceTypeLabel(m.type).toLowerCase()}`, v && plateText(v.plate)]) ?? "Manutenção",
        subtitle: join([br(day), m.provider, cost != null && money(cost)]),
        body: join([services.join(", "), specs.join(", "), m.description], " · "),
        keywords: words([...plateKeywords(v?.plate), m.provider]),
        targetType: "maintenance",
        targetId: m.id,
        dates: dates(day),
        amounts: amounts(cost),
        boost: 0,
        occurredAt: m.performedAt,
        details: details([
          ["Dia", br(day)],
          ["Veículo", v && `${plateText(v.plate)} · ${vehicleName(v)}`],
          ["Serviços", services.join(", ")],
          ["Oficina", m.provider],
          ["Valor", cost != null ? money(cost) : null],
          ["Km", m.mileage != null ? m.mileage.toLocaleString("pt-BR") : null],
        ]),
      });
    }

    for (const r of maintenanceRequests) {
      const v = vehicleById.get(r.vehicleId);
      const rental = r.rentalId ? rentalById.get(r.rentalId) : null;
      const who = r.customerId ? customerById.get(r.customerId) : null;
      const status = MAINTENANCE_REQUEST_STATUS_LABELS[r.status] ?? r.status;
      // createdAt is an instant: the day is Brasília's (UTC−3).
      const day = calDay(new Date(r.createdAt.getTime() - 3 * 3_600_000));
      out.push({
        entityType: "maintenanceRequest",
        entityId: r.id,
        companyId: r.companyId,
        title: join([`Pedido de manutenção`, v && plateText(v.plate)]) ?? "Pedido de manutenção",
        subtitle: join([status, who?.name, rental?.code, br(day)]),
        body: r.description,
        keywords: words([...plateKeywords(v?.plate), rental?.code]),
        targetType: "vehicle",
        targetId: r.vehicleId,
        dates: dates(day),
        amounts: [],
        boost: r.status === "OPEN" ? 1 : 0,
        occurredAt: r.createdAt,
        details: details([
          ["Situação", status],
          ["Veículo", v && `${plateText(v.plate)} · ${vehicleName(v)}`],
          ["Cliente", who?.name],
          ["O que precisa", r.description],
          ["Km do painel", r.mileage != null ? r.mileage.toLocaleString("pt-BR") : null],
        ]),
      });
    }

    for (const d of customerDebts) {
      const c = customerById.get(d.customerId);
      const amount = num(d.amount);
      const day = calDay(d.incurredAt);
      out.push({
        entityType: "customerDebt",
        entityId: d.id,
        companyId: d.companyId,
        title: join([customerDebtOriginLabel(d.origin), c?.name]) ?? "Débito",
        subtitle: join([amount != null && money(amount), br(day)]),
        body: join([d.description, d.notes], " · "),
        keywords: null,
        targetType: "customer",
        targetId: d.customerId,
        dates: dates(day),
        amounts: amounts(amount),
        boost: 0,
        occurredAt: d.incurredAt,
        details: details([["Origem", customerDebtOriginLabel(d.origin)], ["Cliente", c?.name], ["Valor", amount != null ? money(amount) : null], ["Dia do fato", br(day)]]),
      });
    }

    for (const r of receipts) {
      const rental = rentalById.get(r.rentalId);
      const c = rental ? customerById.get(rental.customerId) : undefined;
      const amount = num(r.amount);
      const day = calDay(r.receivedAt);
      out.push({
        entityType: "receipt",
        entityId: r.id,
        companyId: rental?.companyId ?? null,
        title: join(["Pix recebido", c?.name]) ?? "Pix recebido",
        subtitle: join([amount != null && money(amount), br(day), rental?.code]),
        body: r.notes,
        keywords: words([rental?.code]),
        targetType: "rental",
        targetId: r.rentalId,
        dates: dates(day),
        amounts: amounts(amount),
        boost: 0,
        occurredAt: r.receivedAt,
        details: details([["Valor", amount != null ? money(amount) : null], ["Dia", br(day)], ["Cliente", c?.name], ["Locação", rental?.code]]),
      });
    }

    for (const l of leads) {
      const wanted = l.desiredModel?.name ?? l.desiredVehicle;
      out.push({
        entityType: "lead",
        entityId: l.id,
        companyId: l.companyId,
        title: l.isTest ? `${l.name} (teste)` : l.name,
        subtitle: join([l.phone, leadStatusLabel(l.status), wanted]),
        body: join([l.notes, l.lostReason], " · "),
        keywords: words([l.email, ...phoneKeywords(l.phone)]),
        targetType: "lead",
        targetId: l.id,
        dates: dates(tsDay(l.createdAt)),
        amounts: [],
        boost: ["WON", "LOST"].includes(l.status) || l.isTest ? 0 : 1,
        occurredAt: l.createdAt,
        details: details([["Estágio", leadStatusLabel(l.status)], ["Telefone", l.phone], ["E-mail", l.email], ["Quer", wanted]]),
      });
    }

    for (const p of proposals) {
      const lead = p.leadId ? leadById.get(p.leadId) : undefined;
      const v = p.vehicleId ? vehicleById.get(p.vehicleId) : undefined;
      const who = p.recipientName ?? lead?.name;
      out.push({
        entityType: "proposal",
        entityId: p.id,
        companyId: p.companyId,
        title: join(["Proposta", who]) ?? "Proposta",
        subtitle: join([proposalStatusLabel(p.status), br(tsDay(p.createdAt)), v && plateText(v.plate)]),
        body: null,
        keywords: words([p.recipientEmail, ...phoneKeywords(p.recipientPhone ?? lead?.phone)]),
        targetType: "proposal",
        targetId: p.id,
        dates: dates(tsDay(p.createdAt)),
        amounts: [],
        boost: p.status === "SENT" ? 1 : 0,
        occurredAt: p.createdAt,
        details: details([["Situação", proposalStatusLabel(p.status)], ["Para", who], ["Veículo", v && `${plateText(v.plate)} · ${vehicleName(v)}`]]),
      });
    }

    for (const d of documents) {
      if (SKIP_OWNERS.has(d.ownerType)) continue;
      const owner = documentOwnerName(d.ownerType, d.ownerId);
      out.push({
        entityType: "document",
        entityId: d.id,
        companyId: d.companyId,
        title: d.filename,
        subtitle: join([d.category?.name, documentOwnerLabel(d.ownerType), owner, br(tsDay(d.createdAt))]),
        body: d.searchText?.text ?? null,
        keywords: null,
        targetType: "document",
        targetId: d.id,
        dates: dates(tsDay(d.createdAt)),
        amounts: [],
        boost: 0,
        occurredAt: d.createdAt,
        details: details([["Tipo", d.category?.name], ["De", join([documentOwnerLabel(d.ownerType), owner])], ["Enviado em", br(tsDay(d.createdAt))]]),
      });
    }

    function documentOwnerName(ownerType: string, ownerId: string): string | null {
      switch (ownerType) {
        case "VEHICLE": {
          const v = vehicleById.get(ownerId);
          return v ? plateText(v.plate) : null;
        }
        case "CUSTOMER":
          return customerById.get(ownerId)?.name ?? null;
        case "RENTAL": {
          const r = rentalById.get(ownerId);
          return r ? join([r.code, customerById.get(r.customerId)?.name]) : null;
        }
        case "LEAD":
          return leadById.get(ownerId)?.name ?? null;
        default:
          return null;
      }
    }

    for (const i of inspections) {
      const v = vehicleById.get(i.vehicleId);
      const rental = i.rentalId ? rentalById.get(i.rentalId) : undefined;
      const day = tsDay(i.createdAt);
      out.push({
        entityType: "inspection",
        entityId: i.id,
        companyId: i.companyId,
        title: join(["Vistoria", v && plateText(v.plate)]) ?? "Vistoria",
        subtitle: join([br(day), inspectionActorLabel(i.performedBy), rental?.code, i.mileage != null && `${i.mileage.toLocaleString("pt-BR")} km`]),
        body: i.notes,
        keywords: words([...plateKeywords(v?.plate), rental?.code]),
        targetType: "inspection",
        targetId: i.id,
        dates: dates(day),
        amounts: [],
        boost: 0,
        occurredAt: i.createdAt,
        details: details([["Dia", br(day)], ["Veículo", v && `${plateText(v.plate)} · ${vehicleName(v)}`], ["Feita por", inspectionActorLabel(i.performedBy)], ["Locação", rental?.code]]),
      });
    }

    for (const d of debts) {
      const lenders = d.lenders.map((l) => l.name).join(", ");
      const principal = num(d.principal);
      const v = d.vehicleId ? vehicleById.get(d.vehicleId) : undefined;
      out.push({
        entityType: "debt",
        entityId: d.id,
        companyId: d.companyId,
        title: join([debtKindLabel(d.kind), lenders]) ?? debtKindLabel(d.kind),
        subtitle: join([principal != null && money(principal), br(calDay(d.borrowedAt)), v && plateText(v.plate)]),
        body: d.notes,
        keywords: words([...plateKeywords(v?.plate)]),
        targetType: "debt",
        targetId: d.id,
        dates: dates(calDay(d.borrowedAt), calDay(d.dueDate)),
        amounts: amounts(principal),
        boost: 0,
        occurredAt: d.borrowedAt,
        details: details([["Tipo", debtKindLabel(d.kind)], ["Credores", lenders], ["Valor", principal != null ? money(principal) : null], ["Desde", br(calDay(d.borrowedAt))]]),
      });
    }

    for (const e of expenses) {
      const amount = num(e.amount);
      const v = e.vehicleId ? vehicleById.get(e.vehicleId) : undefined;
      const month = calDay(e.competence)?.slice(0, 7) ?? null;
      const status = EXPENSE_STATUS_LABELS[e.status] ?? e.status;
      out.push({
        entityType: "expense",
        entityId: e.id,
        companyId: e.companyId,
        title: e.supplier?.name ?? e.description ?? "Gasto avulso",
        subtitle: join([amount != null && money(amount), month && `${month.slice(5)}/${month.slice(0, 4)}`, status, v && plateText(v.plate)]),
        body: join([e.description, e.notes], " · "),
        keywords: words([...plateKeywords(v?.plate)]),
        targetType: "expense",
        targetId: month,
        dates: dates(calDay(e.paidAt)),
        amounts: amounts(amount),
        boost: 0,
        occurredAt: e.paidAt ?? e.competence,
        details: details([["Situação", status], ["Valor", amount != null ? money(amount) : null], ["Mês", month && `${month.slice(5)}/${month.slice(0, 4)}`], ["Pago em", br(calDay(e.paidAt))]]),
      });
    }

    for (const s of suppliers) {
      const monthly = num(s.monthlyAmount);
      out.push({
        entityType: "supplier",
        entityId: s.id,
        companyId: s.companyId,
        title: s.name,
        subtitle: join([supplierScopeLabel(s.scope), monthly != null && `${money(monthly)}/mês`, !s.active && "Inativo"]),
        body: null,
        keywords: null,
        targetType: "supplier",
        targetId: s.id,
        dates: [],
        amounts: amounts(monthly),
        boost: s.active ? 0 : -1,
        occurredAt: null,
        details: details([["Tipo", supplierScopeLabel(s.scope)], ["Valor", monthly != null ? `${money(monthly)}/mês` : null]]),
      });
    }

    for (const p of partners) {
      out.push({
        entityType: "partner",
        entityId: p.id,
        companyId: p.companyId,
        title: p.tradeName ? `${p.name} (${p.tradeName})` : p.name,
        subtitle: join([p.email, p.phone, !p.active && "Inativo"]),
        body: null,
        keywords: words([p.email, ...phoneKeywords(p.phone)]),
        targetType: "partner",
        targetId: p.id,
        dates: [],
        amounts: [],
        boost: 0,
        occurredAt: null,
        details: details([["E-mail", p.email], ["Telefone", p.phone]]),
      });
    }

    if (!scope) return out;
    // Leaf tables were already loaded by scope; the whole ones are cut here.
    return out.filter((e) => !WHOLE_TYPES.has(e.entityType) || scope.byType(e.entityType).has(e.entityId));
  }
}

/** Beyond this many affected records an incremental pass is no cheaper: sync everything. */
const MAX_SCOPED_IDS = 2000;
/** Types whose tables are always loaded whole (others read names from them). */
const WHOLE_TYPES = new Set(["customer", "vehicle", "rental", "lead", "supplier", "partner"]);

interface Stamped {
  id: string;
  updatedAt: Date;
}

/**
 * What an incremental pass touches: the records changed since `since`, and
 * the ones that show them — a rental shows its customer and vehicle; a
 * customer/vehicle shows whether (and by whom) it is rented now.
 */
export function changeScope(
  since: Date,
  t: {
    customers: Stamped[];
    vehicles: (Stamped & { model: { updatedAt: Date; brand: { updatedAt: Date } } })[];
    rentals: (Stamped & { customerId: string; vehicleId: string })[];
    leads: Stamped[];
    suppliers: Stamped[];
    partners: Stamped[];
  },
) {
  const after = (d: Date) => d.getTime() > since.getTime();
  const changed = (rows: Stamped[]) => new Set(rows.filter((r) => after(r.updatedAt)).map((r) => r.id));
  const customer = changed(t.customers);
  const vehicle = new Set(
    t.vehicles.filter((v) => after(v.updatedAt) || after(v.model.updatedAt) || after(v.model.brand.updatedAt)).map((v) => v.id),
  );
  const rental = new Set<string>();
  for (const r of t.rentals) {
    if (after(r.updatedAt)) {
      rental.add(r.id);
      customer.add(r.customerId);
      vehicle.add(r.vehicleId);
    }
  }
  for (const r of t.rentals) if (customer.has(r.customerId) || vehicle.has(r.vehicleId)) rental.add(r.id);
  const lead = changed(t.leads);
  const supplier = changed(t.suppliers);
  const partner = changed(t.partners);
  const sets: Record<string, Set<string>> = { customer, vehicle, rental, lead, supplier, partner };
  const all = new Set([...customer, ...vehicle, ...rental, ...lead, ...supplier, ...partner]);
  return {
    customer,
    vehicle,
    rental,
    lead,
    supplier,
    all,
    size: all.size,
    byType: (type: string) => sets[type] ?? new Set<string>(),
  };
}
