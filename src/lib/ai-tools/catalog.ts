import type { Prisma } from "@prisma/client";
import { z } from "zod";
import type { AiToolContext, AiToolInfo } from "@/core/ai-tools/ai-tool.entity";
import { ValidationError } from "@/core/shared/errors";
import { fieldCipher } from "@/infra/crypto/field-cipher";
import { prisma } from "@/infra/db/prisma";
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

/**
 * The AI tools of the system: ONE catalog for the in-app chat and the MCP
 * server. Read tools only look (small, explicit projections — never a CPF,
 * never money moving); draft tools edit the document open in the editor and
 * save nothing (the human saves). Who may call what is AiPermissionService.
 */
export interface AiTool extends AiToolInfo {
  run(input: unknown, ctx: AiToolContext): Promise<unknown>;
}

const LIST_LIMIT = 20;
const money = (d: Prisma.Decimal | null) => (d == null ? null : d.toNumber());
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const label = (map: Record<string, string>, code: string | null) => (code ? (map[code] ?? code) : null);

function parse<S extends z.ZodTypeAny>(schema: S, input: unknown): z.infer<S> {
  const result = schema.safeParse(input ?? {});
  if (!result.success) {
    throw new ValidationError(
      `Entrada inválida: ${result.error.issues.map((i) => `${i.path.join(".") || "entrada"} ${i.message}`).join("; ")}`,
    );
  }
  return result.data;
}

function documentOf(ctx: AiToolContext) {
  if (!ctx.document) throw new ValidationError("Não há documento aberto nesta conversa.");
  return ctx.document;
}

/** Exact, single occurrence: an ambiguous edit is refused, not guessed. */
function locate(html: string, snippet: string): number {
  const at = html.indexOf(snippet);
  if (at < 0) {
    throw new ValidationError(
      "Trecho não encontrado no documento. Leia o documento de novo (ler_documento) e copie o trecho exatamente.",
    );
  }
  if (html.indexOf(snippet, at + 1) >= 0) {
    throw new ValidationError("O trecho aparece mais de uma vez. Use um trecho maior, que seja único.");
  }
  return at;
}

const vehicleLabel = (v: { plate: string; year: number; color: string | null; model: { name: string; brand: { name: string } } }) =>
  `${v.model.brand.name} ${v.model.name} ${v.year}${v.color ? ` ${v.color}` : ""} · ${v.plate}`;

const VEHICLE_INCLUDE = { model: { include: { brand: true } } } as const;

const searchRentals = z.object({
  busca: z.string().trim().max(80).optional(),
  situacao: z.string().optional(),
});
const byIdOrCode = z.object({ id: z.string().trim().min(1).max(60) });
const searchText = z.object({ busca: z.string().trim().max(80).optional() });
const searchVehicles = z.object({ busca: z.string().trim().max(80).optional(), situacao: z.string().optional() });
const replaceSnippet = z.object({ trecho_atual: z.string().min(1), novo_trecho: z.string() });
const insertSnippet = z.object({ depois_de: z.string().min(1), novo_trecho: z.string().min(1) });
const removeSnippet = z.object({ trecho: z.string().min(1) });
const rewrite = z.object({ html: z.string().min(1) });

export const AI_TOOLS: AiTool[] = [
  // --- Read (chat + MCP) ---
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
      "Detalhe de uma locação pelo id ou código (LOC-…): datas, valor e periodicidade, forma e dia de cobrança, caução, observações, cliente e veículo.",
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
        cliente: { id: r.customer.id, nome: r.customer.name, telefone: r.customer.phone, email: r.customer.email },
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
          isTest: false,
          ...(busca
            ? {
                OR: [
                  { name: { contains: busca, mode: "insensitive" } },
                  { email: { contains: busca, mode: "insensitive" } },
                  { phone: { contains: busca.replace(/\D/g, "") || busca } },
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
    description: "Detalhe de um cliente pelo id: contato, cidade, profissão, estado civil e as locações dele. Não traz CPF.",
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
        locacoes: c.rentals.map((r) => ({ codigo: r.code, situacao: label(RENTAL_STATUS_LABELS, r.status), inicio: day(r.startDate) })),
      };
    },
  },
  {
    name: "buscar_veiculos",
    title: "Buscar veículos",
    description: "Lista veículos (até 20) pela placa, marca ou modelo. Filtro opcional de situação (AVAILABLE, RENTED, MAINTENANCE, INACTIVE).",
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
        include: VEHICLE_INCLUDE,
        orderBy: { plate: "asc" },
        take: LIST_LIMIT,
      });
      return rows.map((v) => ({ id: v.id, descricao: vehicleLabel(v), situacao: label(VEHICLE_STATUS_LABELS, v.status) }));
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

  // --- Draft: the open document (chat only, nothing saved) ---
  {
    name: "ler_documento",
    title: "Ler o documento",
    description: "Devolve o HTML atual do documento aberto no editor (com as edições já feitas nesta conversa). Leia antes de editar.",
    kind: "draft",
    channels: ["chat"],
    inputSchema: { type: "object", properties: {} },
    async run(_input, ctx) {
      return { html: documentOf(ctx).html };
    },
  },
  {
    name: "substituir_trecho",
    title: "Editar um trecho",
    description:
      "Troca um trecho EXATO do HTML por outro. `trecho_atual` deve aparecer uma única vez (copie do ler_documento). Prefira trechos pequenos: só o que muda.",
    kind: "draft",
    channels: ["chat"],
    inputSchema: {
      type: "object",
      properties: {
        trecho_atual: { type: "string", description: "Trecho exato do HTML atual" },
        novo_trecho: { type: "string", description: "HTML que entra no lugar" },
      },
      required: ["trecho_atual", "novo_trecho"],
    },
    async run(input, ctx) {
      const { trecho_atual, novo_trecho } = parse(replaceSnippet, input);
      const doc = documentOf(ctx);
      const at = locate(doc.html, trecho_atual);
      doc.html = doc.html.slice(0, at) + novo_trecho + doc.html.slice(at + trecho_atual.length);
      return { ok: true };
    },
  },
  {
    name: "inserir_trecho",
    title: "Inserir um trecho",
    description: "Insere HTML novo logo DEPOIS de um trecho exato e único do documento (ex.: uma cláusula nova depois de outra).",
    kind: "draft",
    channels: ["chat"],
    inputSchema: {
      type: "object",
      properties: {
        depois_de: { type: "string", description: "Trecho exato, depois do qual inserir" },
        novo_trecho: { type: "string", description: "HTML a inserir" },
      },
      required: ["depois_de", "novo_trecho"],
    },
    async run(input, ctx) {
      const { depois_de, novo_trecho } = parse(insertSnippet, input);
      const doc = documentOf(ctx);
      const end = locate(doc.html, depois_de) + depois_de.length;
      doc.html = doc.html.slice(0, end) + novo_trecho + doc.html.slice(end);
      return { ok: true };
    },
  },
  {
    name: "remover_trecho",
    title: "Remover um trecho",
    description: "Remove um trecho exato e único do documento.",
    kind: "draft",
    channels: ["chat"],
    inputSchema: {
      type: "object",
      properties: { trecho: { type: "string", description: "Trecho exato a remover" } },
      required: ["trecho"],
    },
    async run(input, ctx) {
      const { trecho } = parse(removeSnippet, input);
      const doc = documentOf(ctx);
      const at = locate(doc.html, trecho);
      doc.html = doc.html.slice(0, at) + doc.html.slice(at + trecho.length);
      return { ok: true };
    },
  },
  {
    name: "reescrever_documento",
    title: "Reescrever o documento",
    description:
      "Substitui o documento INTEIRO. Só quando o pedido muda o texto todo; para ajustes, use substituir_trecho/inserir_trecho — reescrever arrisca mexer no que não foi pedido.",
    kind: "draft",
    channels: ["chat"],
    inputSchema: {
      type: "object",
      properties: { html: { type: "string", description: "O HTML completo novo" } },
      required: ["html"],
    },
    async run(input, ctx) {
      const { html } = parse(rewrite, input);
      documentOf(ctx).html = html;
      return { ok: true };
    },
  },
];

/** The catalog without implementations (screens, grants, MCP listing). */
export function aiToolInfos(): AiToolInfo[] {
  return AI_TOOLS.map((tool) => ({
    name: tool.name,
    title: tool.title,
    description: tool.description,
    kind: tool.kind,
    channels: tool.channels,
    inputSchema: tool.inputSchema,
  }));
}

export function aiToolByName(name: string): AiTool | undefined {
  return AI_TOOLS.find((t) => t.name === name);
}
