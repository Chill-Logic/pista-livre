import { MAINTENANCE_PAID_BY_LABELS } from "@/core/maintenances/maintenance-payer";
import { z } from "zod";
import { ValidationError } from "@/core/shared/errors";
import { monthKeyOf } from "@/core/shared/month";
import { env } from "@/infra/config/env";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { searchDocuments } from "@/lib/document-tree";
import {
  MAINTENANCE_PAYER_LABELS,
  defaultAnalysisPeriod,
  analysisPeriodError,
  type AnalysisDimension,
  type AnalysisMeasures,
} from "@/core/analytics/maintenance-analysis";
import { todayISOInBrasilia } from "@/core/shared/date";
import { loadMaintenanceAnalysis } from "@/infra/analytics/maintenance-analysis-source";
import { maintenanceCandidates } from "@/lib/reimbursements/approve";
import { documentLink } from "./company";
import {
  DOCUMENT_OWNER_LABELS,
  EXPENSE_PAYMENT_METHOD_LABELS,
  EXPENSE_STATUS_LABELS,
  INSPECTION_ACTOR_LABELS,
  INSPECTION_TYPE_LABELS,
  MAINTENANCE_SERVICE_LABELS,
  MAINTENANCE_TYPE_LABELS,
  REIMBURSEMENT_STATUS_LABELS,
  SUPPLIER_BILLING_LABELS,
  SUPPLIER_SCOPE_LABELS,
} from "@/lib/labels";
import { type AiTool, LIST_LIMIT, byIdOrCode, day, isoDay, label, money, parse } from "../shared";

/** Accent/case-insensitive "contains" (same idea as the list routes' `q`). */
const fold = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const matches = (q: string | undefined, ...values: (string | null | undefined)[]) =>
  !q || values.some((v) => v != null && fold(v).includes(fold(q)));
/**
 * Loose name match, for when the exact one finds nothing: any query word of 5+
 * letters sharing its first 5 with a word of the name ("contador" →
 * "Contabilidade").
 */
const roughlyMatches = (q: string, name: string) => {
  const words = fold(name).split(/[^a-z0-9]+/);
  return fold(q)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 5)
    .some((w) => words.some((n) => n.startsWith(w.slice(0, 5))));
};
/** Plates are stored without punctuation ("ABC1D23"). */
const plateOf = (q: string) => q.replace(/[^A-Za-z0-9]/g, "");
const matchesVehicle = (q: string | undefined, plate: string, vehicleLabel: string) =>
  !q || matches(q, vehicleLabel) || (plateOf(q).length > 0 && matches(plateOf(q), plate));

/** A filter given as the code (PENDING) or the Portuguese label (Pago). */
function codeOf(map: Record<string, string>, value: string | undefined, what: string): string | undefined {
  if (!value) return undefined;
  const code =
    Object.keys(map).find((k) => k === value.toUpperCase() || fold(map[k]) === fold(value)) ??
    Object.keys(map).find((k) => fold(map[k]).startsWith(fold(value)));
  if (!code) throw new ValidationError(`${what} desconhecido(a): use ${Object.values(map).join(", ")}.`);
  return code;
}

/** A timestamp as the calendar day in Brasília (a vistoria at 22h stays on its day). */
const brDay = (d: Date | null | undefined) =>
  d ? d.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }) : null;
const inRange = (d: string | null, de?: string, ate?: string) =>
  !de && !ate ? true : !!d && (!de || d >= de) && (!ate || d <= ate);

/** Names of who did it (staff user or portal customer), one query each. */
async function actorNames(refs: { userId: string | null; customerId: string | null }[]) {
  const userIds = [...new Set(refs.map((r) => r.userId).filter((v): v is string => !!v))];
  const customerIds = [...new Set(refs.map((r) => r.customerId).filter((v): v is string => !!v))];
  const [users, customers] = await Promise.all([
    userIds.length ? prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }) : [],
    customerIds.length
      ? prisma.customer.findMany({ where: { id: { in: customerIds } }, select: { id: true, name: true } })
      : [],
  ]);
  const byId = new Map([...users, ...customers].map((x) => [x.id, x.name]));
  return (r: { userId: string | null; customerId: string | null }) =>
    byId.get(r.customerId ?? "") ?? byId.get(r.userId ?? "") ?? null;
}

const servicesOf = (services: string[], details: Record<string, string> | null) =>
  services.map((code) => {
    const name = label(MAINTENANCE_SERVICE_LABELS, code);
    return details?.[code] ? `${name} (${details[code]})` : name;
  });

const vehicleText = (v: { plate: string; brand: { name: string }; model: { name: string } }) =>
  `${v.brand.name} ${v.model.name} · ${v.plate}`;

const searchMaintenances = z.object({
  veiculo: z.string().trim().max(80).optional(),
  locacao: z.string().trim().max(60).optional(),
  tipo: z.string().trim().max(40).optional(),
  de: isoDay.optional(),
  ate: isoDay.optional(),
});
const searchInspections = searchMaintenances;
const searchSuppliers = z.object({
  busca: z.string().trim().max(80).optional(),
  veiculo: z.string().trim().max(80).optional(),
});
const supplierHistoryInput = z.object({
  id: z.string().trim().min(1).max(60),
  meses: z.number().int().min(1).max(24).optional(),
});
const searchDocs = z.object({
  busca: z.string().trim().max(80).optional(),
  dono: z.string().trim().max(80).optional(),
});
const searchReimbursements = z.object({
  situacao: z.string().trim().max(40).optional(),
  cliente: z.string().trim().max(80).optional(),
  de: isoDay.optional(),
  ate: isoDay.optional(),
});

/** "agrupar_por" da análise de manutenção (como a equipe fala) → dimensão. */
const ANALYSIS_GROUPS: Record<string, AnalysisDimension> = {
  veiculo: "vehicle",
  modelo: "model",
  ano: "year",
  dono: "owner",
  cliente: "customer",
  locacao: "rental",
  mes: "month",
  tempo_de_locacao: "tenure",
  tipo: "type",
  servico: "service",
  oficina: "provider",
  quem_pagou: "payer",
};
const maintenanceAnalysisInput = z.object({
  agrupar_por: z.enum(Object.keys(ANALYSIS_GROUPS) as [string, ...string[]]).optional(),
  de: isoDay.optional(),
  ate: isoDay.optional(),
  limite: z.number().int().min(1).max(50).optional(),
});
const measuresOut = (m: AnalysisMeasures) => ({
  manutencoes: m.count,
  sem_valor_informado: m.withoutCost,
  custo: m.cost,
  meses_de_veiculo: m.fleetMonths,
  custo_por_moto_mes: m.costPerVehicleMonth,
  km_rodados: m.km,
  custo_por_km: m.costPerKm,
  receita: m.revenue,
  percentual_da_receita: m.revenueShare,
});

const DATE_RANGE = {
  de: { type: "string", description: "A partir de (AAAA-MM-DD)" },
  ate: { type: "string", description: "Até (AAAA-MM-DD, inclusive)" },
};

/**
 * Operação (chat + MCP), read only. Each entity follows buscar → ver (detail,
 * with its history): maintenances, inspections, fixed costs (with the months'
 * bills), documents (metadata only) and reimbursements. No totals made here:
 * money totals only when a service already computes them.
 */
export const OPERATIONS_TOOLS: AiTool[] = [
  {
    name: "buscar_manutencoes",
    title: "Buscar manutenções",
    description:
      "Use para achar manutenções feitas (o histórico de manutenção de um veículo ou locação, ou num período). Devolve até 20, mais recentes primeiro: id, data, tipo (Preventiva, Corretiva, Revisão, Outra), serviços, veículo, locação, oficina, km e custo gravado. Filtros opcionais: veiculo (placa ou modelo), locacao (código LOC-…), tipo e período (de/ate pela data da manutenção). Para descrição, quem registrou e anexos, chame em seguida ver_manutencao com o id. Não traz total: não some os custos.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        veiculo: { type: "string", description: "Placa ou modelo do veículo" },
        locacao: { type: "string", description: "Código da locação (LOC-…)" },
        tipo: { type: "string", description: "Preventiva, Corretiva, Revisão ou Outra" },
        ...DATE_RANGE,
      },
    },
    async run(input) {
      const { veiculo, locacao, tipo, de, ate } = parse(searchMaintenances, input);
      const type = codeOf(MAINTENANCE_TYPE_LABELS, tipo, "Tipo");
      const all = (await container.maintenances.listAll()).filter(
        (m) =>
          (!type || m.type === type) &&
          matchesVehicle(veiculo, m.plate, m.vehicleLabel) &&
          (!locacao || (m.rentalCode != null && matches(locacao, m.rentalCode))) &&
          inRange(day(m.performedAt), de, ate),
      );
      return {
        encontradas: all.length,
        manutencoes: all.slice(0, LIST_LIMIT).map((m) => ({
          id: m.id,
          data: day(m.performedAt),
          tipo: label(MAINTENANCE_TYPE_LABELS, m.type),
          servicos: servicesOf(m.services, m.serviceDetails),
          veiculo: `${m.vehicleLabel} · ${m.plate}`,
          locacao: m.rentalCode,
          oficina: m.provider,
          km: m.mileage,
          custo: money(m.cost),
          registrada_por: m.performedByCustomerId ? "Cliente (portal)" : "Equipe",
          quem_pagou: MAINTENANCE_PAID_BY_LABELS[m.paidBy],
        })),
      };
    },
  },
  {
    name: "ver_manutencao",
    title: "Ver manutenção",
    description:
      "Use depois de buscar_manutencoes, com o id, para o detalhe de UMA manutenção: data, tipo, serviços (com especificação), descrição, oficina, km, custo gravado, veículo, locação e cliente, quem registrou, quantos anexos tem (sem links) e os pedidos de reembolso que nasceram dela (para ver um, chame ver_reembolso).",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", description: "Id da manutenção (de buscar_manutencoes)" } },
      required: ["id"],
    },
    async run(input) {
      const { id } = parse(byIdOrCode, input);
      const m = await container.maintenances.getById(id); // 404 if missing
      const [vehicle, rental, documents, refunds, nameOf] = await Promise.all([
        container.vehicles.getById(m.vehicleId),
        m.rentalId ? container.rentals.getById(m.rentalId) : null,
        container.documents.listByOwner("MAINTENANCE", id),
        prisma.reimbursementRequest.findMany({
          where: { maintenanceId: id },
          select: { id: true, status: true, amount: true, createdAt: true },
          orderBy: { createdAt: "desc" },
        }),
        actorNames([{ userId: m.performedByUserId, customerId: m.performedByCustomerId }]),
      ]);
      return {
        id: m.id,
        data: day(m.performedAt),
        tipo: label(MAINTENANCE_TYPE_LABELS, m.type),
        servicos: servicesOf(m.services, m.serviceDetails),
        descricao: m.description,
        oficina: m.provider,
        km: m.mileage,
        custo: money(m.cost),
        veiculo: { id: vehicle.id, descricao: vehicleText(vehicle) },
        locacao: rental ? { id: rental.id, codigo: rental.code, cliente: rental.customer.name } : null,
        registrada_por: m.performedByCustomerId ? "Cliente (portal)" : "Equipe",
        quem_pagou: MAINTENANCE_PAID_BY_LABELS[m.paidBy],
        quem_registrou: nameOf({ userId: m.performedByUserId, customerId: m.performedByCustomerId }),
        registrada_em: brDay(m.createdAt),
        anexos: documents.length,
        reembolsos: refunds.map((r) => ({
          id: r.id,
          situacao: label(REIMBURSEMENT_STATUS_LABELS, r.status),
          valor: money(r.amount),
          pedido_em: brDay(r.createdAt),
        })),
      };
    },
  },
  {
    name: "analise_de_manutencao",
    title: "Análise de manutenção (taxa de manutenção)",
    description:
      "Use para \"qual a nossa taxa de manutenção\", \"qual veículo/modelo/cliente gasta mais\", \"quanto da receita vai para manutenção\", \"custo por km\". Números prontos do servidor (não some nem divida): custo, R$ por veículo-mês, R$ por km (só onde há leitura de odômetro) e % da receita das locações (aluguel recebido, sem caução). agrupar_por: veiculo, modelo, ano, dono (empresa ou parceiro), cliente, locacao, mes, tempo_de_locacao, tipo, servico, oficina, quem_pagou; sem ele, só o total da frota. Em tipo/servico/oficina/quem_pagou o denominador é a frota inteira. No serviço, o custo de uma manutenção com vários serviços é dividido igualmente entre eles. de/ate AAAA-MM-DD (padrão: últimos 12 meses); limite padrão 20 (máx. 50). Mande também o link da tela.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        agrupar_por: {
          type: "string",
          enum: Object.keys(ANALYSIS_GROUPS),
          description: "Como cortar (sem ele: total da frota)",
        },
        ...DATE_RANGE,
        limite: { type: "number", description: "Quantas linhas (1 a 50, padrão 20)" },
      },
    },
    async run(input) {
      const q = parse(maintenanceAnalysisInput, input);
      const fallback = defaultAnalysisPeriod(todayISOInBrasilia());
      const from = q.de ?? fallback.from;
      const to = q.ate ?? fallback.to;
      const error = analysisPeriodError(from, to);
      if (error) throw new ValidationError(error);
      const dimension = q.agrupar_por ? ANALYSIS_GROUPS[q.agrupar_por] : null;
      const a = await loadMaintenanceAnalysis({ dimension, from, to });
      const params = new URLSearchParams({ de: from, ate: to });
      if (dimension) params.set("por", dimension);
      return {
        periodo: { de: a.from, ate: a.to },
        frota: measuresOut(a.totals),
        veiculos_com_km_medido: `${a.kmCoverage.withKm} de ${a.kmCoverage.vehicles}`,
        denominador_da_frota_inteira: a.fleetWide,
        linhas: a.rows.slice(0, q.limite ?? LIST_LIMIT).map((r) => ({
          grupo: r.label,
          detalhe: r.detail,
          ...measuresOut(r),
        })),
        total_de_linhas: a.rows.length,
        link: `${env.SPA_GESTAO_URL.replace(/\/$/, "")}/gestao/manutencoes/analise?${params}`,
        quem_pagou_rotulos: dimension === "payer" ? MAINTENANCE_PAYER_LABELS : undefined,
      };
    },
  },
  {
    name: "buscar_vistorias",
    title: "Buscar vistorias",
    description:
      "Use para achar vistorias (o histórico de vistorias e de km de um veículo ou locação, ou num período). Devolve até 20, mais recentes primeiro: id, data, tipo (Vistoria completa ou Leitura de km), km, quantidade de fotos, quem fez (Locadora/Locatário e o nome), veículo e locação. Filtros opcionais: veiculo (placa ou modelo), locacao (código LOC-…), tipo e período (de/ate). Para as checagens e observações, chame em seguida ver_vistoria com o id.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        veiculo: { type: "string", description: "Placa ou modelo do veículo" },
        locacao: { type: "string", description: "Código da locação (LOC-…)" },
        tipo: { type: "string", description: "Vistoria completa (FULL) ou Leitura de km (KM)" },
        ...DATE_RANGE,
      },
    },
    async run(input) {
      const { veiculo, locacao, tipo, de, ate } = parse(searchInspections, input);
      const type = codeOf(INSPECTION_TYPE_LABELS, tipo, "Tipo");
      const all = (await container.inspections.listAll())
        .filter(
          (i) =>
            (!type || i.type === type) &&
            matchesVehicle(veiculo, i.plate, i.vehicleLabel) &&
            (!locacao || (i.rentalCode != null && matches(locacao, i.rentalCode))) &&
            inRange(brDay(i.createdAt), de, ate),
        )
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      const page = all.slice(0, LIST_LIMIT);
      const nameOf = await actorNames(
        page.map((i) => ({ userId: i.performedByUserId, customerId: i.performedByCustomerId })),
      );
      return {
        encontradas: all.length,
        vistorias: page.map((i) => ({
          id: i.id,
          data: brDay(i.createdAt),
          tipo: label(INSPECTION_TYPE_LABELS, i.type),
          km: i.mileage,
          fotos: i.attachments,
          feita_por: label(INSPECTION_ACTOR_LABELS, i.performedBy),
          quem: nameOf({ userId: i.performedByUserId, customerId: i.performedByCustomerId }),
          veiculo: `${i.vehicleLabel} · ${i.plate}`,
          locacao: i.rentalCode,
        })),
      };
    },
  },
  {
    name: "ver_vistoria",
    title: "Ver vistoria",
    description:
      "Use depois de buscar_vistorias, com o id, para o detalhe de UMA vistoria: data, tipo, km, observações, quem fez, veículo, locação e cliente, as checagens (item, ok ou não, observação), as leituras, o link da página da vistoria (com a galeria de fotos) e cada foto com o seu link (abre no sistema, só logado). Para \"fotos da última vistoria do veículo X\": buscar_vistorias com o veículo, pegue a mais recente e chame esta; mande o link da página (e os das fotos, se pedirem uma específica).",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", description: "Id da vistoria (de buscar_vistorias)" } },
      required: ["id"],
    },
    async run(input) {
      const { id } = parse(byIdOrCode, input);
      const v = await container.inspections.getById(id); // 404 if missing
      const [vehicle, rental, nameOf] = await Promise.all([
        container.vehicles.getById(v.vehicleId),
        v.rentalId ? container.rentals.getById(v.rentalId) : null,
        actorNames([{ userId: v.performedByUserId, customerId: v.performedByCustomerId }]),
      ]);
      const items = [...v.items].sort((a, b) => a.position - b.position);
      const photos = items.filter((i) => i.kind === "PHOTO");
      return {
        id: v.id,
        data: brDay(v.createdAt),
        tipo: label(INSPECTION_TYPE_LABELS, v.type),
        km: v.mileage,
        observacoes: v.notes,
        feita_por: label(INSPECTION_ACTOR_LABELS, v.performedBy),
        quem: nameOf({ userId: v.performedByUserId, customerId: v.performedByCustomerId }),
        veiculo: { id: vehicle.id, descricao: vehicleText(vehicle) },
        locacao: rental ? { id: rental.id, codigo: rental.code, cliente: rental.customer.name } : null,
        checagens: items
          .filter((i) => i.kind === "CHECK")
          .map((i) => ({ item: i.label, ok: i.boolValue, observacao: i.textValue })),
        leituras: items
          .filter((i) => i.kind === "READING")
          .map((i) => ({ item: i.label, valor: i.numericValue ?? i.textValue })),
        pagina: `${env.SPA_GESTAO_URL.replace(/\/$/, "")}/gestao/vistorias/${v.id}`,
        fotos: {
          quantidade: photos.filter((p) => p.documentId).length,
          itens: photos.map((p) => ({ foto: p.label, link: p.documentId ? documentLink(p.documentId) : null })),
        },
      };
    },
  },
  {
    name: "buscar_custos_fixos",
    title: "Buscar custos fixos",
    description:
      "Use para achar um custo fixo (contas que se repetem todo mês: contador, seguro, rastreador, aluguel do galpão…) pelo nome, ou os custos ligados a um veículo. Devolve até 20: id, nome, se é da empresa ou por veículo, valor base por mês, como a conta chega, dia do vencimento, desde/vale até (AAAA-MM), se está ativo e quantos veículos estão vinculados. Filtros opcionais: busca (nome) e veiculo (placa ou modelo); se a busca não achar nada, tente sem filtro e escolha pelo nome. Para saber se um mês já foi pago (ex.: \"já pagamos o contador?\") ou ver os veículos e valores de cada um, chame em seguida ver_custo_fixo com o id.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        busca: { type: "string", description: "Nome do custo (ex.: contador, seguro)" },
        veiculo: { type: "string", description: "Placa ou modelo do veículo" },
      },
    },
    async run(input) {
      const { busca, veiculo } = parse(searchSuppliers, input);
      const every = await container.suppliers.list();
      let suppliers = every.filter((s) => matches(busca, s.name));
      if (busca && !suppliers.length) suppliers = every.filter((s) => roughlyMatches(busca, s.name));
      if (veiculo) {
        const plate = plateOf(veiculo);
        const vehicles = await prisma.vehicle.findMany({
          where: {
            OR: [
              ...(plate ? [{ plate: { contains: plate, mode: "insensitive" as const } }] : []),
              { model: { name: { contains: veiculo, mode: "insensitive" } } },
            ],
          },
          select: { id: true },
          take: LIST_LIMIT,
        });
        if (!vehicles.length) throw new ValidationError("Veículo não encontrado.");
        const linked = (await Promise.all(vehicles.map((v) => container.suppliers.linksByVehicle(v.id)))).flat();
        const ids = new Set(linked.map((l) => l.supplierId));
        suppliers = suppliers.filter((s) => ids.has(s.id));
      }
      const page = suppliers.slice(0, LIST_LIMIT);
      const links = await Promise.all(
        page.map((s) => (s.scope === "VEHICLE" ? container.suppliers.linksBySupplier(s.id) : [])),
      );
      return {
        encontrados: suppliers.length,
        custos_fixos: page.map((s, i) => ({
          id: s.id,
          nome: s.name,
          escopo: label(SUPPLIER_SCOPE_LABELS, s.scope),
          valor_base_mensal: money(s.monthlyAmount),
          moeda: s.currency,
          forma_de_pagamento: label(EXPENSE_PAYMENT_METHOD_LABELS, s.paymentMethod),
          como_e_cobrado: label(SUPPLIER_BILLING_LABELS, s.billing),
          vence_todo_dia: s.dueDay,
          desde: s.startsOn ? monthKeyOf(s.startsOn) : null,
          vale_ate: s.endsOn ? monthKeyOf(s.endsOn) : null,
          ativo: s.active,
          quantidade_de_veiculos: links[i].length,
        })),
      };
    },
  },
  {
    name: "ver_custo_fixo",
    title: "Ver custo fixo",
    description:
      "Use depois de buscar_custos_fixos, com o id, para o detalhe de UM custo fixo e o histórico mês a mês (mais recente primeiro): em cada mês, cada conta com o valor previsto, a situação (Em aberto, Pago, Pago em parte, Sem cobrança), o valor pago, o dia do pagamento, o vencimento e se tem comprovante anexado; e os totais do mês (previsto, pago, em aberto) já calculados pelo servidor. É assim que se responde \"já pagamos o contador este mês?\". Também traz os veículos vinculados com o valor de cada um. `meses` limita o histórico (padrão 6, até 24).",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Id do custo fixo (de buscar_custos_fixos)" },
        meses: { type: "number", description: "Quantos meses de histórico (padrão 6, até 24)" },
      },
      required: ["id"],
    },
    async run(input) {
      const { id, meses } = parse(supplierHistoryInput, input);
      const s = await container.suppliers.getById(id); // 404 if missing
      const [links, history] = await Promise.all([
        s.scope === "VEHICLE" ? container.suppliers.linksBySupplier(id) : [],
        container.expenses.supplierHistory(id),
      ]);
      const months = history.slice(0, meses ?? 6);
      const expenseIds = months.flatMap((m) => m.items.flatMap((i) => (i.expense ? [i.expense.id] : [])));
      const receipts = expenseIds.length ? await container.documents.listByOwnerIds("EXPENSE", expenseIds) : [];
      const withReceipt = new Set(receipts.map((d) => d.ownerId));
      return {
        id: s.id,
        nome: s.name,
        escopo: label(SUPPLIER_SCOPE_LABELS, s.scope),
        valor_base_mensal: money(s.monthlyAmount),
        moeda: s.currency,
        forma_de_pagamento: label(EXPENSE_PAYMENT_METHOD_LABELS, s.paymentMethod),
        como_e_cobrado: label(SUPPLIER_BILLING_LABELS, s.billing),
        vence_todo_dia: s.dueDay,
        desde: s.startsOn ? monthKeyOf(s.startsOn) : null,
        vale_ate: s.endsOn ? monthKeyOf(s.endsOn) : null,
        ativo: s.active,
        veiculos: links.slice(0, LIST_LIMIT).map((l) => ({
          veiculo: `${l.vehicleLabel} · ${l.plate}`,
          valor_mensal: money(l.monthlyAmount),
          ativo: l.active,
        })),
        quantidade_de_veiculos: links.length,
        meses_no_historico: history.length,
        historico: months.map((m) => ({
          mes: m.month,
          contas: m.items.map((i) => ({
            descricao: i.vehicle ? `${i.description} · ${i.vehicle.plate}` : i.description,
            // Em reais (cotação do dia + acréscimo do cartão quando a moeda é outra).
            previsto: money(i.expected),
            previsto_na_moeda: i.currency === "BRL" ? null : money(i.expectedForeign),
            situacao: label(EXPENSE_STATUS_LABELS, i.status),
            valor_pago: i.status === "PAID" || i.status === "PARTIAL" ? money(i.amount) : null,
            pago_em: day(i.paidAt),
            vencimento: day(i.dueDate),
            tem_comprovante: i.expense ? withReceipt.has(i.expense.id) : false,
            observacao: i.expense?.notes ?? null,
          })),
          totais: {
            previsto: money(m.totals.expected),
            pago: money(m.totals.paid),
            em_aberto: money(m.totals.open),
          },
        })),
      };
    },
  },
  {
    name: "buscar_documentos",
    title: "Buscar documentos",
    description:
      "Use para saber se um documento existe e onde está guardado (ex.: \"tem a CNH do João?\", \"o CRLV do veículo ABC1D23\"). Devolve até 20, mais recentes primeiro, os dados do arquivo (nome, pasta: tipo de dono › dono › categoria, categoria, tamanho, tipo e datas) e o `link` da página que abre o arquivo no sistema (Ver/Baixar, só para quem está logado) — mande esse link quando a pessoa pedir o documento. Nunca o conteúdo. `busca` procura no nome do arquivo, no dono e na categoria; `dono` restringe pelo dono (nome do cliente, código da locação, placa) ou pelo tipo de pasta (Clientes, Locações, Veículos…).",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        busca: { type: "string", description: "Nome do arquivo, dono ou categoria" },
        dono: { type: "string", description: "Dono (cliente, locação, placa) ou tipo de pasta" },
      },
    },
    async run(input) {
      const { busca, dono } = parse(searchDocs, input);
      // The gestão's own document search (≤ 100 newest hits), so the folder
      // names match what the screen shows.
      const hits = (await searchDocuments(busca ?? "")).filter((h) => matches(dono, h.location));
      return {
        encontrados: hits.length,
        documentos: hits
          .sort((a, b) => b.document.createdAt.getTime() - a.document.createdAt.getTime())
          .slice(0, LIST_LIMIT)
          .map(({ document: d, location }) => ({
            id: d.id,
            nome: d.filename,
            pasta: location,
            tipo_de_dono: DOCUMENT_OWNER_LABELS[d.ownerType] ?? d.ownerType,
            categoria: d.category?.name ?? "Sem categoria",
            tamanho_kb: Math.max(1, Math.round(d.size / 1024)),
            tipo_de_arquivo: d.contentType,
            enviado_em: brDay(d.createdAt),
            assinado_em: brDay(d.signedAt),
            enviado_pelo_cliente: d.uploadedByCustomerId != null,
            link: documentLink(d.id),
          })),
      };
    },
  },
  {
    name: "buscar_reembolsos",
    title: "Buscar reembolsos",
    description:
      "Use para achar pedidos de reembolso dos clientes (a fila do que espera análise, ou os de um cliente). Devolve até 20, mais recentes primeiro: id, valor pedido, motivo, situação (Aguardando análise, Aprovado, Recusado, Pago, Falhou), cliente, locação e datas. Filtros opcionais: situacao, cliente (nome) e período (de/ate pela data do pedido). Para a observação da equipe, o pagamento feito por fora e a manutenção de origem, chame em seguida ver_reembolso com o id. Não traz chave pix. Não traz total: não some os valores.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        situacao: { type: "string", description: "Aguardando análise (PENDING), Recusado (REJECTED), Pago (PAID)…" },
        cliente: { type: "string", description: "Nome do cliente" },
        ...DATE_RANGE,
      },
    },
    async run(input) {
      const { situacao, cliente, de, ate } = parse(searchReimbursements, input);
      const status = codeOf(REIMBURSEMENT_STATUS_LABELS, situacao, "Situação");
      const all = (await container.reimbursements.listAll(status as never))
        .filter((r) => matches(cliente, r.customerName) && inRange(brDay(r.createdAt), de, ate))
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      return {
        encontrados: all.length,
        reembolsos: all.slice(0, LIST_LIMIT).map((r) => ({
          id: r.id,
          situacao: label(REIMBURSEMENT_STATUS_LABELS, r.status),
          valor: money(r.amount),
          motivo: r.reason,
          cliente: r.customerName ?? null,
          locacao: r.rentalCode ?? null,
          pedido_em: brDay(r.createdAt),
          analisado_em: brDay(r.reviewedAt),
          pago_em: brDay(r.paidAt),
        })),
      };
    },
  },
  {
    name: "ver_reembolso",
    title: "Ver reembolso",
    description:
      "Use depois de buscar_reembolsos, com o id, para o detalhe de UM pedido de reembolso: valor pedido, motivo, situação, cliente, locação e veículo, a manutenção vinculada (data, tipo, serviços, custo; para mais, chame ver_manutencao) ou o motivo de não ser manutenção, quem aprovou e quando, observação da equipe (ex.: motivo da recusa), o pagamento registrado por fora (data, valor, nota), os anexos (nomes) e, se ainda não tem manutenção vinculada, as manutenções candidatas do veículo (para aprovar_reembolso). Para VER os anexos (recibo, hodômetro), chame anexos_do_reembolso. Nunca a chave pix.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", description: "Id do pedido (de buscar_reembolsos)" } },
      required: ["id"],
    },
    async run(input) {
      const { id } = parse(byIdOrCode, input);
      const [r] = await container.reimbursements.byIds([id]);
      if (!r) throw new ValidationError("Pedido de reembolso não encontrado.");
      const [names, maintenance, receipts, approver] = await Promise.all([
        prisma.reimbursementRequest.findUnique({
          where: { id },
          select: {
            customer: { select: { name: true } },
            rental: { select: { code: true, vehicle: { select: { plate: true } } } },
          },
        }),
        r.maintenanceId ? container.maintenances.getById(r.maintenanceId).catch(() => null) : null,
        container.documents.listByOwner("REIMBURSEMENT", id),
        r.approvedByUserId ? prisma.user.findUnique({ where: { id: r.approvedByUserId }, select: { name: true } }) : null,
      ]);
      const candidates =
        r.status === "PENDING" && !r.maintenanceId ? (await maintenanceCandidates(r)).candidates.slice(0, 5) : [];
      return {
        id: r.id,
        situacao: label(REIMBURSEMENT_STATUS_LABELS, r.status),
        valor: money(r.amount),
        motivo: r.reason,
        km_no_painel: r.mileage ?? null,
        cliente: { id: r.customerId, nome: names?.customer.name ?? r.customerName ?? null },
        locacao: r.rentalId ? { id: r.rentalId, codigo: names?.rental?.code ?? r.rentalCode ?? null } : null,
        veiculo: names?.rental?.vehicle?.plate ?? null,
        manutencao: maintenance
          ? {
              id: maintenance.id,
              data: day(maintenance.performedAt),
              tipo: label(MAINTENANCE_TYPE_LABELS, maintenance.type),
              servicos: maintenance.services.map((s) => label(MAINTENANCE_SERVICE_LABELS, s)),
              custo: money(maintenance.cost),
            }
          : null,
        nao_e_manutencao: r.notMaintenanceReason,
        vinculo:
          maintenance || r.notMaintenanceReason
            ? null
            : "Sem manutenção vinculada: para aprovar, ligue a uma (manutencao_id), crie uma (nova_manutencao) ou diga por que não é manutenção.",
        manutencoes_candidatas: candidates.map((c) => ({
          id: c.id,
          data: day(c.performedAt),
          servicos: c.services.map((s) => label(MAINTENANCE_SERVICE_LABELS, s)),
          custo: c.cost,
          oficina: c.provider,
          sugestao: c.match === "exact" ? "mesmo valor" : c.match === "close" ? "data próxima" : null,
        })),
        aprovado: r.approvedAt ? { em: brDay(r.approvedAt), por: approver?.name ?? null } : null,
        observacao_da_equipe: r.staffNote,
        pedido_em: brDay(r.createdAt),
        analisado_em: brDay(r.reviewedAt),
        pagamento_por_fora: r.paidAt
          ? { pago_em: brDay(r.paidAt), valor_pago: money(r.paidAmount), nota: r.paidNote }
          : null,
        anexos: receipts.map((d) => d.filename),
      };
    },
  },
];
