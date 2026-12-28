import { z } from "zod";
import { customerPhoneWhere } from "@/infra/db/phone-search";
import { additionalDriversView } from "@/lib/additional-drivers-view";
import { careHistory } from "@/lib/rentals/care-history";
import { allowsReimbursement, type MaintenanceRule } from "@/core/rentals/rental.entity";
import { ValidationError } from "@/core/shared/errors";
import { fieldCipher } from "@/infra/crypto/field-cipher";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { REAL_CUSTOMER } from "@/infra/db/metrics-scope";
import {
  CAUTION_TYPE_LABELS,
  CUSTOMER_STATUS_LABELS,
  LEAD_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  RATE_PERIOD_LABELS,
  RENTAL_STATUS_LABELS,
  VEHICLE_STATUS_LABELS,
  WEEKDAY_LABELS,
} from "@/lib/labels";
import {
  type AiTool,
  LIST_LIMIT,
  VEHICLE_INCLUDE,
  byIdOrCode,
  day,
  label,
  money,
  parse,
  searchText,
  vehicleLabel,
} from "../shared";

/** The vehicle's latest km reading: from an inspection or a maintenance, whichever is newer. */
async function latestMileage(vehicleId: string) {
  const [inspection, maintenance] = await Promise.all([
    container.inspections.latestMileageReading(vehicleId),
    container.maintenances.latestMileageReading(vehicleId),
  ]);
  const best =
    inspection && (!maintenance || inspection.at >= maintenance.at)
      ? { reading: inspection, origem: "vistoria" }
      : maintenance
        ? { reading: maintenance, origem: "manutenção" }
        : null;
  return best
    ? { km: best.reading.mileage, em: best.reading.at.toISOString().slice(0, 10), origem: best.origem }
    : null;
}

const searchRentals = z.object({
  busca: z.string().trim().max(80).optional(),
  situacao: z.string().optional(),
});
const searchVehicles = z.object({ busca: z.string().trim().max(80).optional(), situacao: z.string().optional() });

/** Registers (chat + MCP): rentals, customers, vehicles, plans, contract templates, a lead. Never a CPF. */
export const REGISTER_TOOLS: AiTool[] = [
  {
    name: "buscar_locacoes",
    title: "Buscar locações",
    description:
      "Lista locações (até 20, mais recentes primeiro). Busca pelo código (LOC-…), nome do cliente ou placa. Filtro opcional de situação (ACTIVE, RESERVED, CONTRACT_PENDING, RETURNED…).",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        busca: { type: "string", description: "Código, nome do cliente ou placa" },
        situacao: { type: "string", description: "Código da situação (ex.: ACTIVE)" },
      },
    },
    async run(input) {
      const { busca, situacao } = parse(searchRentals, input);
      const rows = await prisma.rental.findMany({
        where: {
          ...(situacao ? { status: situacao as never } : {}),
          ...(busca
            ? {
                OR: [
                  { code: { contains: busca, mode: "insensitive" } },
                  { customer: { name: { contains: busca, mode: "insensitive" } } },
                  { vehicle: { plate: { contains: busca.replace(/[^A-Za-z0-9]/g, ""), mode: "insensitive" } } },
                ],
              }
            : {}),
        },
        include: { customer: { select: { name: true } }, vehicle: { include: VEHICLE_INCLUDE } },
        orderBy: { createdAt: "desc" },
        take: LIST_LIMIT,
      });
      return rows.map((r) => ({
        id: r.id,
        codigo: r.code,
        situacao: label(RENTAL_STATUS_LABELS, r.status),
        cliente: r.customer.name,
        veiculo: vehicleLabel(r.vehicle),
        valor: money(r.rate),
        periodicidade: label(RATE_PERIOD_LABELS, r.ratePeriod),
        inicio: day(r.startDate),
        fim: day(r.endDate),
      }));
    },
  },
  {
    name: "ver_locacao",
    title: "Ver locação",
    description:
      "Detalhe de uma locação pelo id ou código (LOC-…): datas, valor e periodicidade, forma e dia de cobrança, caução, observações, condutores adicionais, a regra de manutenção (empresa arca × cliente cuida do óleo) com o histórico de cuidados (trocas de óleo com o km entre elas — intervalo acima de 1.000 km aparece como atrasado —, km rodado desde a última troca, revisões e pedidos de manutenção com o tipo: use para 'o cliente trocou o óleo direitinho?', 'cuidou bem do veículo?'), as notas da equipe (título, texto, quem escreveu, quando e quantos arquivos), cliente e veículo.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", description: "Id ou código (LOC-…)" } },
      required: ["id"],
    },
    async run(input) {
      const { id } = parse(byIdOrCode, input);
      const r = await prisma.rental.findFirst({
        where: { OR: [{ id }, { code: id.toUpperCase() }] },
        include: {
          customer: { select: { id: true, name: true, phone: true, email: true } },
          vehicle: { include: VEHICLE_INCLUDE },
        },
      });
      if (!r) throw new ValidationError("Locação não encontrada.");
      const notes = await prisma.note.findMany({
        where: { ownerType: "RENTAL", ownerId: r.id },
        orderBy: { createdAt: "desc" },
        take: 20,
      });
      const noteFiles = notes.length
        ? await prisma.document.groupBy({
            by: ["ownerId"],
            where: { ownerType: "NOTE", ownerId: { in: notes.map((n) => n.id) } },
            _count: true,
          })
        : [];
      return {
        id: r.id,
        codigo: r.code,
        situacao: label(RENTAL_STATUS_LABELS, r.status),
        inicio: day(r.startDate),
        fim: day(r.endDate),
        valor: money(r.rate),
        periodicidade: label(RATE_PERIOD_LABELS, r.ratePeriod),
        forma_de_pagamento: label(PAYMENT_METHOD_LABELS, r.paymentMethod),
        dia_de_cobranca: r.paymentWeekday != null ? (WEEKDAY_LABELS[r.paymentWeekday] ?? null) : null,
        caucao: r.cautionType
          ? {
              tipo: label(CAUTION_TYPE_LABELS, r.cautionType),
              total: money(r.cautionTotal),
              parcela: money(r.cautionInstallmentValue),
            }
          : null,
        observacoes: r.notes,
        cliente_pode_pedir_reembolso: allowsReimbursement(r),
        ...(await careHistoryForTool(r)),
        notas: notes.map((n) => ({
          titulo: n.title,
          texto: n.body,
          autor: n.authorName,
          em: n.createdAt.toISOString(),
          arquivos: noteFiles.find((f) => f.ownerId === n.id)?._count ?? 0,
        })),
        cliente: { id: r.customer.id, nome: r.customer.name, telefone: r.customer.phone, email: r.customer.email },
        condutores_adicionais: (await additionalDriversView(r.id)).map((d) => ({
          nome: d.customer?.name ?? "?",
          desde: d.startsAt,
          taxa: d.feeStatus === "PENDING" ? "na próxima cobrança de aluguel" : d.feeStatus === "APPLIED" ? "já cobrada" : d.feeStatus === "WAIVED" ? "dispensada" : "sem taxa",
        })),
        veiculo: { id: r.vehicle.id, descricao: vehicleLabel(r.vehicle) },
      };
    },
  },
  {
    name: "buscar_clientes",
    title: "Buscar clientes",
    description: "Lista clientes (até 20) pelo nome, e-mail ou telefone. Não traz CPF.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: { busca: { type: "string", description: "Nome, e-mail ou telefone" } },
    },
    async run(input) {
      const { busca } = parse(searchText, input);
      const rows = await prisma.customer.findMany({
        where: {
          ...REAL_CUSTOMER,
          ...(busca
            ? {
                OR: [
                  { name: { contains: busca, mode: "insensitive" } },
                  { email: { contains: busca, mode: "insensitive" } },
                  // By the canonical key: the stored phone has a mask ("(21) 98765-4321").
                  ...customerPhoneWhere(busca),
                ],
              }
            : {}),
        },
        select: { id: true, name: true, email: true, phone: true, status: true },
        orderBy: { name: "asc" },
        take: LIST_LIMIT,
      });
      return rows.map((c) => ({
        id: c.id,
        nome: c.name,
        email: c.email,
        telefone: c.phone,
        situacao: label(CUSTOMER_STATUS_LABELS, c.status),
      }));
    },
  },
  {
    name: "ver_cliente",
    title: "Ver cliente",
    description: "Detalhe de um cliente pelo id: contato, cidade, profissão, estado civil, os contatos de emergência (lista, com posição) e as locações dele. Não traz CPF. Para mudar os contatos de emergência: ajustar_contatos_de_emergencia.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", description: "Id do cliente" } },
      required: ["id"],
    },
    async run(input) {
      const { id } = parse(byIdOrCode, input);
      const c = await prisma.customer.findUnique({
        where: { id },
        include: { rentals: { select: { code: true, status: true, startDate: true }, orderBy: { startDate: "desc" } } },
      });
      if (!c) throw new ValidationError("Cliente não encontrado.");
      return {
        id: c.id,
        nome: c.name,
        email: c.email,
        telefone: c.phone,
        situacao: label(CUSTOMER_STATUS_LABELS, c.status),
        cidade: fieldCipher.decrypt(c.city),
        estado: fieldCipher.decrypt(c.state),
        profissao: c.profession,
        estado_civil: c.maritalStatus,
        // A lista do cadastro (posição 1 = o primeiro), como o domínio lê.
        contatos_de_emergencia: (await container.customers.getById(c.id)).emergencyContacts.map((e, i) => ({
          posicao: i + 1,
          nome: e.name,
          vinculo: e.relation,
          telefone: e.phone,
          email: e.email,
        })),
        locacoes: c.rentals.map((r) => ({ codigo: r.code, situacao: label(RENTAL_STATUS_LABELS, r.status), inicio: day(r.startDate) })),
      };
    },
  },
  {
    name: "notificacoes_do_cliente",
    title: "Notificações do cliente no Asaas",
    description:
      "Como o Asaas avisa este cliente das cobranças (lido ao vivo do Asaas): para cada aviso (cobrança criada, aviso de vencimento, linha digitável, atraso, pagamento recebido, cobrança alterada), se está ligado, por quais canais (e-mail, SMS, WhatsApp, ligação) e quantos dias antes do vencimento (aviso) ou depois (atraso). Só leitura: mudar é na ficha do cliente, card \"Notificações do Asaas\". Cliente não vinculado ao Asaas = lista vazia.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", description: "Id do cliente" } },
      required: ["id"],
    },
    async run(input) {
      const { id } = parse(byIdOrCode, input);
      const c = await prisma.customer.findUnique({
        where: { id },
        select: { id: true, name: true, asaasCustomerId: true },
      });
      if (!c) throw new ValidationError("Cliente não encontrado.");
      if (!c.asaasCustomerId) {
        return { cliente: c.name, vinculado_ao_asaas: false, avisos: [] };
      }
      const EVENTS: Record<string, string> = {
        PAYMENT_CREATED: "Cobrança criada",
        PAYMENT_UPDATED: "Cobrança alterada",
        PAYMENT_DUEDATE_WARNING: "Aviso de vencimento",
        SEND_LINHA_DIGITAVEL: "Linha digitável do boleto",
        PAYMENT_OVERDUE: "Cobrança vencida",
        PAYMENT_RECEIVED: "Pagamento recebido",
      };
      const list = await container.billing.listNotifications(c.id);
      const allOff = await container.asaasNotificationTemplates.disabledOf(c.asaasCustomerId);
      return {
        cliente: c.name,
        vinculado_ao_asaas: true,
        ...(allOff
          ? { todas_desligadas: "Sim: o Asaas não avisa este cliente de nada (os avisos abaixo só valem se religar)." }
          : {}),
        avisos: list.map((n) => ({
          aviso: EVENTS[n.event] ?? n.event,
          ligado: n.enabled,
          canais: [
            n.emailEnabledForCustomer && "e-mail",
            n.smsEnabledForCustomer && "SMS",
            n.whatsappEnabledForCustomer && "WhatsApp",
            n.phoneCallEnabledForCustomer && "ligação",
          ].filter(Boolean),
          ...(n.event === "PAYMENT_DUEDATE_WARNING"
            ? { dias_antes_do_vencimento: n.scheduleOffset }
            : n.event === "PAYMENT_OVERDUE"
              ? { dias_depois_do_vencimento: n.scheduleOffset }
              : {}),
        })),
      };
    },
  },
  {
    name: "buscar_veiculos",
    title: "Buscar veículos",
    description: "Lista veículos (até 20) pela placa, marca ou modelo, com o titular (nome no documento), o proprietário (a empresa ou um parceiro) e o KM ATUAL (a leitura mais recente entre vistorias e manutenções, com a data e de onde veio). Use para \"qual o km do veículo X?\". Filtro opcional de situação (AVAILABLE, RENTED, MAINTENANCE, INACTIVE).",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        busca: { type: "string", description: "Placa, marca ou modelo" },
        situacao: { type: "string", description: "Código da situação (ex.: AVAILABLE)" },
      },
    },
    async run(input) {
      const { busca, situacao } = parse(searchVehicles, input);
      const rows = await prisma.vehicle.findMany({
        where: {
          ...(situacao ? { status: situacao as never } : {}),
          ...(busca
            ? {
                OR: [
                  { plate: { contains: busca.replace(/[^A-Za-z0-9]/g, ""), mode: "insensitive" } },
                  { model: { name: { contains: busca, mode: "insensitive" } } },
                  { model: { brand: { name: { contains: busca, mode: "insensitive" } } } },
                ],
              }
            : {}),
        },
        include: { ...VEHICLE_INCLUDE, titleHolderPartner: { select: { name: true } }, ownerPartner: { select: { name: true } } },
        orderBy: { plate: "asc" },
        take: LIST_LIMIT,
      });
      const mileages = await Promise.all(rows.map((v) => latestMileage(v.id)));
      return rows.map((v, i) => ({
        id: v.id,
        descricao: vehicleLabel(v),
        situacao: label(VEHICLE_STATUS_LABELS, v.status),
        titular: v.titleHolderPartner?.name ?? "Empresa",
        proprietario: v.ownerPartner?.name ?? "Empresa",
        km_atual: mileages[i]?.km ?? null,
        km_lido_em: mileages[i]?.em ?? null,
        km_origem: mileages[i]?.origem ?? "sem leitura (nenhuma vistoria ou manutenção com km)",
      }));
    },
  },
  {
    name: "listar_planos",
    title: "Listar planos",
    description: "Os planos comerciais ativos: nome, valor, periodicidade, prazo, se renova, fidelidade, se o veículo fica com o cliente e o que inclui.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: { type: "object", properties: {} },
    async run() {
      const rows = await prisma.plan.findMany({ where: { active: true }, orderBy: { sortOrder: "asc" } });
      return rows.map((p) => ({
        nome: p.name,
        descricao: p.description,
        valor: money(p.rate),
        periodicidade: label(RATE_PERIOD_LABELS, p.ratePeriod),
        prazo_meses: p.durationMonths,
        renovavel: p.renewable,
        sem_fidelidade: p.noFidelity,
        veiculo_fica_com_o_cliente: p.ownershipAtEnd,
        inclui: p.highlights,
      }));
    },
  },
  {
    name: "listar_modelos_de_contrato",
    title: "Listar modelos de contrato",
    description: "Os modelos de contrato cadastrados: nome, versão e se está ativo.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: { type: "object", properties: {} },
    async run() {
      const rows = await prisma.contractTemplate.findMany({
        select: { id: true, name: true, version: true, active: true },
        orderBy: { name: "asc" },
      });
      return rows.map((t) => ({ id: t.id, nome: t.name, versao: t.version, ativo: t.active }));
    },
  },
  {
    name: "ver_lead",
    title: "Ver lead do CRM",
    description: "Detalhe de um lead do CRM pelo id: contato, estágio, veículo desejado, plano de interesse, apps em que trabalha e observações.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", description: "Id do lead" } },
      required: ["id"],
    },
    async run(input) {
      const { id } = parse(byIdOrCode, input);
      const l = await prisma.lead.findUnique({ where: { id } });
      if (!l) throw new ValidationError("Lead não encontrado.");
      const plan = l.interestedPlanId
        ? await prisma.plan.findUnique({ where: { id: l.interestedPlanId }, select: { name: true } })
        : null;
      return {
        id: l.id,
        nome: l.name,
        telefone: l.phone,
        email: l.email,
        estagio: label(LEAD_STATUS_LABELS, l.status),
        veiculo_desejado: l.desiredVehicle,
        plano_de_interesse: plan?.name ?? null,
        apps: l.workApps,
        renda: l.incomeType,
        observacoes: l.notes,
      };
    },
  },
];

/** ver_locacao: the maintenance rule and the care history, in Portuguese. */
async function careHistoryForTool(r: { id: string; maintenanceRule: string }) {
  const h = await careHistory({ id: r.id, maintenanceRule: r.maintenanceRule as MaintenanceRule });
  const km = (n: number | null) => (n == null ? null : `${n.toLocaleString("pt-BR")} km`);
  return {
    regra_de_manutencao: h.ruleLabel,
    historico_de_cuidados: {
      trocas_de_oleo: h.oil.changes.map((c) => ({
        dia: day(c.performedAt),
        km: km(c.mileage),
        desde_a_anterior: km(c.kmSincePrevious),
        dias_desde_a_anterior: c.daysSincePrevious,
        atrasada: c.late,
        quem_registrou: c.byCustomer ? "cliente" : "equipe",
      })),
      trocas_atrasadas: h.oil.lateCount,
      ultimo_km_conhecido: km(h.oil.lastKnownMileage),
      km_desde_a_ultima_troca: km(h.oil.kmSinceLastChange),
      oleo_vencido_pelo_ultimo_km: h.oil.overdue,
      outras_manutencoes: h.maintenances.map((m) => ({
        dia: day(m.performedAt),
        tipo: m.type,
        km: km(m.mileage),
        descricao: m.description,
        quem_registrou: m.byCustomer ? "cliente" : "equipe",
      })),
      pedidos_de_manutencao: h.requests.map((q) => ({
        dia: day(q.createdAt),
        tipo: q.kindLabel ?? "sem tipo (antes de 05/12/2026)",
        situacao: q.status,
        o_que_precisa: q.description,
        km: km(q.mileage),
      })),
    },
  };
}
