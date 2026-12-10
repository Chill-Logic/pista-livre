import { z } from "zod";
import { CUSTOMER_DEBT_ORIGINS } from "@/core/customer-debts/customer-debt.entity";
import { MAINTENANCE_SERVICES, MAINTENANCE_TYPES } from "@/core/maintenances/maintenance.entity";
import {
  MAINTENANCE_PAID_BY,
  MAINTENANCE_PAID_BY_LABELS,
  type MaintenancePaidBy,
} from "@/core/maintenances/maintenance-payer";
import { todayCalendarInBrasilia } from "@/core/shared/date";
import { ValidationError } from "@/core/shared/errors";
import { env } from "@/infra/config/env";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import {
  CUSTOMER_DEBT_ORIGIN_LABELS,
  MAINTENANCE_SERVICE_LABELS,
  MAINTENANCE_TYPE_LABELS,
} from "@/lib/labels";
import { linkRequestToMaintenance, openRequestFor } from "@/lib/maintenance-requests/link";
import { SIMILAR_WINDOW_DAYS, sameDebt, similarMaintenance } from "../duplicates";
import { type AiTool, VEHICLE_INCLUDE, day, isoDay, money, parse, vehicleLabel } from "../shared";

const gestao = (path: string) => `${env.SPA_GESTAO_URL.replace(/\/$/, "")}/gestao/${path}`;
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const CONFIRM_NOTE =
  "Não grava na hora: devolve uma prévia, e a ação só acontece depois que a pessoa confirmar.";

/** Document categories (slugs from seed-config) a tool may file a file under. */
const MAINTENANCE_FILE_KINDS = ["recibo", "nota-fiscal", "comprovante-de-transferencia", "orcamento", "painel-hodometro", "foto", "outro"] as const;
const DEBT_FILE_KINDS = ["termo-de-acordo", "orcamento", "boletim-de-ocorrencia", "outro"] as const;

const TYPE_BY_WORD: Record<string, (typeof MAINTENANCE_TYPES)[number]> = {
  preventiva: "PREVENTIVE",
  corretiva: "CORRECTIVE",
  revisao: "REVISION",
  revisão: "REVISION",
  outra: "OTHER",
};
const maintenanceType = z
  .string()
  .trim()
  .transform((v) => (MAINTENANCE_TYPES as readonly string[]).includes(v.toUpperCase()) ? v.toUpperCase() : TYPE_BY_WORD[v.toLowerCase()] ?? v)
  .pipe(z.enum(MAINTENANCE_TYPES, { errorMap: () => ({ message: "use Preventiva, Corretiva, Revisão ou Outra" }) }));

export const fileList = <K extends readonly [string, ...string[]]>(kinds: K) =>
  z
    .array(z.object({ anexo_id: z.string().trim().min(1).max(60), tipo: z.enum(kinds) }))
    .max(10)
    .optional();

/**
 * What the maintenance looks like once saved, read back from the database:
 * the reply repeats THIS (the assistant once said the rental wasn't linked
 * because the result didn't mention it — it was).
 */
async function savedMaintenance(id: string) {
  const m = await prisma.maintenance.findUnique({
    where: { id },
    select: {
      performedAt: true,
      cost: true,
      mileage: true,
      provider: true,
      paidBy: true,
      vehicle: { select: { plate: true } },
      rental: { select: { code: true, customer: { select: { name: true } } } },
    },
  });
  if (!m) return null;
  return {
    veiculo: m.vehicle?.plate ?? null,
    locacao: m.rental ? `${m.rental.code} (${m.rental.customer?.name ?? "cliente"})` : "nenhuma vinculada",
    data: m.performedAt.toISOString().slice(0, 10),
    custo: m.cost != null ? Number(m.cost) : null,
    km: m.mileage ?? null,
    oficina: m.provider || null,
    quem_pagou: MAINTENANCE_PAID_BY_LABELS[m.paidBy],
    observacao: "É o que ficou gravado: repita isto na resposta (não deduza nada além).",
  };
}

/** The files must exist and still be unfiled (sent to the AI, not in a record yet). */
export async function checkFiles(items: { anexo_id: string; tipo: string }[] | undefined) {
  if (!items?.length) return [];
  const docs = await prisma.document.findMany({ where: { id: { in: items.map((a) => a.anexo_id) } } });
  return items.map((item) => {
    const doc = docs.find((d) => d.id === item.anexo_id);
    if (!doc) throw new ValidationError(`Anexo ${item.anexo_id} não encontrado: use o anexo_id que veio com o arquivo.`);
    if (doc.ownerType !== "AI_ATTACHMENT") throw new ValidationError(`O anexo "${doc.filename}" já foi guardado em outro cadastro.`);
    return { id: doc.id, filename: doc.filename, kind: item.tipo };
  });
}

/** Moves the files under their new owner, each in its category (only if still unfiled). */
export async function fileUnder(
  ownerType: "MAINTENANCE" | "CUSTOMER_DEBT" | "EXPENSE" | "REIMBURSEMENT" | "MAINTENANCE_REQUEST",
  ownerId: string,
  files: { id: string; kind: string }[],
): Promise<number> {
  if (!files.length) return 0;
  const categories = await prisma.documentCategory.findMany({ where: { ownerType } });
  let moved = 0;
  for (const file of files) {
    const categoryId = categories.find((c) => c.slug === file.kind)?.id ?? null;
    const { count } = await prisma.document.updateMany({
      where: { id: file.id, ownerType: "AI_ATTACHMENT" },
      data: { ownerType, ownerId, categoryId },
    });
    moved += count;
  }
  return moved;
}

const registerSchema = z.object({
  veiculo: z.string().trim().min(1).max(60),
  locacao: z.string().trim().max(60).optional(),
  data: isoDay,
  tipo: maintenanceType,
  servicos: z.array(z.enum(MAINTENANCE_SERVICES)).min(1, "informe ao menos um serviço").max(9),
  especificacoes: z.record(z.string().trim().max(120)).optional(),
  // Required since 01/12/2026 (with the dashboard photo); a request's km counts.
  km: z.number().int().min(1, "informe o km do painel").max(9_999_999).optional(),
  custo: z.number().min(0).max(1_000_000).optional(),
  oficina: z.string().trim().max(160).optional(),
  descricao: z.string().trim().max(2000).optional(),
  quem_pagou: z.enum(MAINTENANCE_PAID_BY).optional(),
  anexos: fileList(MAINTENANCE_FILE_KINDS),
  mesmo_que_pareca_repetida: z.boolean().optional(),
  pedido_id: z.string().trim().min(1).max(60).optional(),
});

const adjustSchema = z.object({
  manutencao_id: z.string().trim().min(1).max(60),
  data: isoDay.optional(),
  tipo: maintenanceType.optional(),
  servicos: z.array(z.enum(MAINTENANCE_SERVICES)).min(1, "informe ao menos um serviço").max(9).optional(),
  especificacoes: z.record(z.string().trim().max(120)).optional(),
  km: z.number().int().min(0).max(2_000_000).optional(),
  custo: z.number().min(0).max(1_000_000).optional(),
  oficina: z.string().trim().max(160).optional(),
  descricao: z.string().trim().max(2000).optional(),
  quem_pagou: z.enum(MAINTENANCE_PAID_BY).optional(),
  /** Rental of the SAME vehicle (= the customer); "" or "nenhuma" unlinks. */
  locacao_id: z.string().trim().max(60).optional(),
  anexos: fileList(MAINTENANCE_FILE_KINDS),
});

const debtSchema = z.object({
  cliente_id: z.string().trim().min(1).max(60),
  origem: z.enum(CUSTOMER_DEBT_ORIGINS),
  valor: z.number().positive().max(1_000_000),
  data_do_fato: isoDay,
  abater_a_partir_de: isoDay.optional(),
  descricao: z.string().trim().max(500).optional(),
  observacoes: z.string().trim().max(2000).optional(),
  anexos: fileList(DEBT_FILE_KINDS),
  mesmo_que_pareca_repetido: z.boolean().optional(),
  manutencao_id: z.string().trim().min(1).max(60).optional(),
  despesa_id: z.string().trim().min(1).max(60).optional(),
  pedido_id: z.string().trim().min(1).max(60).optional(),
});

/** The cost of ours a customer debt passes on (maintenance or expense). */
async function debtSource(maintenanceId?: string, expenseId?: string) {
  if (maintenanceId && expenseId) throw new ValidationError("Use manutencao_id OU despesa_id, não os dois.");
  if (maintenanceId) {
    const m = await prisma.maintenance.findUnique({ where: { id: maintenanceId }, include: { vehicle: { select: { plate: true } } } });
    if (!m) throw new ValidationError("Manutenção não encontrada. Busque com buscar_manutencoes.");
    const what = `${MAINTENANCE_TYPE_LABELS[m.type] ?? m.type} na ${m.vehicle.plate} em ${day(m.performedAt)}`;
    return {
      maintenanceId: m.id,
      expenseId: null,
      amount: money(m.cost),
      day: m.performedAt.toISOString().slice(0, 10),
      description: `Manutenção ${what.charAt(0).toLowerCase()}${what.slice(1)}`,
      label: `Manutenção ${what}${m.cost != null ? ` (${brl(money(m.cost)!)})` : ""}`,
    };
  }
  if (expenseId) {
    const e = await prisma.expense.findUnique({ where: { id: expenseId }, include: { supplier: { select: { name: true } }, vehicle: { select: { plate: true } } } });
    if (!e) throw new ValidationError("Despesa não encontrada.");
    const name = e.description ?? e.supplier?.name ?? "Despesa";
    return {
      maintenanceId: null,
      expenseId: e.id,
      amount: money(e.amount),
      day: (e.paidAt ?? e.competence).toISOString().slice(0, 10),
      description: name,
      label: `Despesa: ${name}${e.vehicle ? ` (${e.vehicle.plate})` : ""}, ${brl(money(e.amount) ?? 0)}`,
    };
  }
  return null;
}

/**
 * Maintenance history and customer debts, written by the AI (chat + MCP):
 * the retroactive import of what happened on WhatsApp is the first use.
 * Both look for the same record already in the system before proposing —
 * an exact repeat is refused, a near one is shown in the preview.
 */
export const MAINTENANCE_WRITE_TOOLS: AiTool[] = [
  {
    name: "registrar_manutencao",
    title: "Registrar manutenção",
    description: `Registra uma manutenção feita (inclusive retroativa) num veículo: veículo (placa ou id), locação (código LOC-… da época, opcional — confira com buscar_locacoes), data AAAA-MM-DD, tipo (Preventiva, Corretiva, Revisão, Outra), serviços (${MAINTENANCE_SERVICES.join(", ")}), especificação por serviço (ex.: {"FLUIDS": "Óleo Motul 20W50"}), km do painel e a FOTO DO PAINEL (anexo tipo painel-hodometro) — os dois OBRIGATÓRIOS; se faltarem, peça antes de propor (com pedido_id, o km e a foto do pedido valem) —, custo, quem pagou a oficina (quem_pagou: COMPANY padrão; CUSTOMER_REIMBURSABLE quando o cliente pagou e pode ser reembolsado; CUSTOMER quando o cliente pagou sem reembolso), oficina, descrição e anexos (recibo, nota, comprovante: anexo_id + tipo). Antes de propor, procura no veículo uma manutenção igual (mesmo dia e valor: recusa) ou parecida (até ${SIMILAR_WINDOW_DAYS} dias, mesmo valor ou serviço: mostra na prévia) — se a pessoa disser que é outra, chame de novo com mesmo_que_pareca_repetida. Valores vêm do recibo ou do que a pessoa disse; nunca invente. Se a pessoa pede o registro mas não sabe o que foi feito, proponha já com o tipo que ela disse (manutenção sem detalhe = Corretiva ou Outra), serviço OTHER e na descrição o que se sabe (quem fez, pix ou valor citado) — não pergunte de novo o que foi feito; ela completa depois com ajustar_manutencao. Pagamento que não é serviço no veículo (vistoria do seguro, taxa, documento, despachante, multa paga pela empresa) NÃO é manutenção: use lancar_despesa. ${CONFIRM_NOTE}`,
    kind: "write",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        veiculo: { type: "string", description: "Placa ou id" },
        locacao: { type: "string", description: "Código LOC-… ou id da locação em que aconteceu (opcional)" },
        data: { type: "string", description: "AAAA-MM-DD" },
        tipo: { type: "string", enum: ["Preventiva", "Corretiva", "Revisão", "Outra"] },
        servicos: { type: "array", items: { type: "string", enum: [...MAINTENANCE_SERVICES] } },
        especificacoes: { type: "object", description: "Por código de serviço: {\"FLUIDS\": \"Óleo 10W40\"}", additionalProperties: { type: "string" } },
        km: { type: "integer" },
        custo: { type: "number", description: "Em reais" },
        oficina: { type: "string" },
        descricao: { type: "string" },
        quem_pagou: {
          type: "string",
          enum: [...MAINTENANCE_PAID_BY],
          description: "Quem pagou a oficina: COMPANY (a empresa, padrão), CUSTOMER (o cliente, sem reembolso — ex.: óleo quando o cliente cuida do óleo) ou CUSTOMER_REIMBURSABLE (o cliente pagou e pode ser reembolsado)",
        },
        anexos: {
          type: "array",
          items: {
            type: "object",
            properties: { anexo_id: { type: "string" }, tipo: { type: "string", enum: [...MAINTENANCE_FILE_KINDS] } },
            required: ["anexo_id", "tipo"],
          },
        },
        mesmo_que_pareca_repetida: { type: "boolean", description: "Só depois que a pessoa confirmar que não é a mesma manutenção" },
        pedido_id: { type: "string", description: "Pedido de manutenção em aberto que ela resolve (buscar_pedidos_manutencao): fecha o pedido e copia o km e a foto do painel" },
      },
      required: ["veiculo", "data", "tipo", "servicos"],
    },
    async prepare(input) {
      const data = parse(registerSchema, input);
      const plate = data.veiculo.toUpperCase().replace(/[^A-Z0-9]/g, "");
      const vehicle = await prisma.vehicle.findFirst({
        where: { OR: [{ id: data.veiculo }, { plate }] },
        include: VEHICLE_INCLUDE,
      });
      if (!vehicle) throw new ValidationError("Veículo não encontrado. Busque com buscar_veiculos.");
      let rental: { id: string; code: string; vehicleId: string } | null = null;
      if (data.locacao) {
        rental = await prisma.rental.findFirst({
          where: { OR: [{ id: data.locacao }, { code: data.locacao.toUpperCase() }] },
          select: { id: true, code: true, vehicleId: true },
        });
        if (!rental) throw new ValidationError("Locação não encontrada. Busque com buscar_locacoes.");
        if (rental.vehicleId !== vehicle.id) {
          throw new ValidationError(`A locação ${rental.code} é de outro veículo.`);
        }
      }
      const performedAt = new Date(`${data.data}T00:00:00Z`);
      if (performedAt > todayCalendarInBrasilia()) throw new ValidationError("A data da manutenção está no futuro.");
      const details = Object.fromEntries(
        Object.entries(data.especificacoes ?? {}).filter(([code, v]) => data.servicos.includes(code as never) && v),
      );

      const nearby = await prisma.maintenance.findMany({
        where: {
          vehicleId: vehicle.id,
          performedAt: {
            gte: new Date(performedAt.getTime() - SIMILAR_WINDOW_DAYS * 86_400_000),
            lte: new Date(performedAt.getTime() + SIMILAR_WINDOW_DAYS * 86_400_000),
          },
        },
        orderBy: { performedAt: "asc" },
      });
      const wanted = { performedAt, cost: data.custo ?? null, services: data.servicos };
      const matches = nearby
        .map((m) => ({ m, kind: similarMaintenance(wanted, { performedAt: m.performedAt, cost: money(m.cost), services: m.services }) }))
        .filter((x) => x.kind);
      const exact = matches.find((x) => x.kind === "exact");
      if (exact && !data.mesmo_que_pareca_repetida) {
        throw new ValidationError(
          `Já existe uma manutenção neste veículo em ${day(exact.m.performedAt)} com o mesmo valor (id ${exact.m.id}, ${gestao(`manutencoes/${exact.m.id}`)}). Se for mesmo outra, confirme com a pessoa e chame de novo com mesmo_que_pareca_repetida.`,
        );
      }
      const files = await checkFiles(data.anexos);
      const request = await openRequestFor(data.pedido_id, vehicle.id);
      // Km and dashboard photo are required: from the conversation, or from the request it resolves.
      const km = data.km ?? request?.mileage ?? null;
      if (!km) throw new ValidationError("Falta o km do painel: peça o km (e a foto do painel) antes de propor.");
      if (!request && !files.some((f) => f.kind === "painel-hodometro")) {
        throw new ValidationError(
          "Falta a foto do painel (hodômetro): peça a foto e mande o anexo_id com tipo painel-hodometro. Se a manutenção resolve um pedido aberto, passe pedido_id (a foto do pedido vale).",
        );
      }
      const servicesText = data.servicos
        .map((s) => `${MAINTENANCE_SERVICE_LABELS[s] ?? s}${details[s] ? ` (${details[s]})` : ""}`)
        .join(", ");
      return {
        summary: `Registrar ${MAINTENANCE_TYPE_LABELS[data.tipo]?.toLowerCase() ?? data.tipo} em ${day(performedAt)} na ${vehicle.plate}: ${servicesText}${data.custo != null ? `, ${brl(data.custo)}` : ""}${files.length ? `, com ${files.length} anexo(s)` : ""}`,
        details: {
          Veículo: vehicleLabel(vehicle),
          Locação: rental?.code ?? null,
          Data: day(performedAt),
          Tipo: MAINTENANCE_TYPE_LABELS[data.tipo] ?? data.tipo,
          Serviços: servicesText,
          Km: km,
          Custo: data.custo != null ? brl(data.custo) : null,
          Oficina: data.oficina || null,
          Descrição: data.descricao || null,
          "Quem pagou": MAINTENANCE_PAID_BY_LABELS[data.quem_pagou ?? "COMPANY"],
          Anexos: files.length ? files.map((f) => `${f.kind} (${f.filename})`).join(", ") : null,
          "Resolve o pedido": request
            ? `"${request.description}" de ${day(request.createdAt)} (copia o km ${request.mileage.toLocaleString("pt-BR")} se faltar e a foto do painel)`
            : null,
          "Atenção — parecidas já registradas": matches.length
            ? matches.map(({ m }) => `${day(m.performedAt)} · ${money(m.cost) != null ? brl(money(m.cost)!) : "sem valor"} · ${m.services.map((s) => MAINTENANCE_SERVICE_LABELS[s] ?? s).join(", ")} (id ${m.id})`).join(" | ")
            : null,
        },
        payload: {
          maintenance: {
            vehicleId: vehicle.id,
            rentalId: rental?.id ?? null,
            type: data.tipo,
            performedAt: data.data,
            services: data.servicos,
            serviceDetails: Object.keys(details).length ? details : null,
            mileage: km,
            cost: data.custo ?? null,
            provider: data.oficina ?? "",
            description: data.descricao ?? "",
            paidBy: data.quem_pagou ?? "COMPANY",
          },
          files,
          requestId: request?.id ?? null,
        },
      };
    },
    async execute(payload, ctx) {
      const { maintenance, files, requestId } = payload as {
        maintenance: Record<string, unknown> & { performedAt: string };
        files: { id: string; kind: string }[];
        requestId?: string | null;
      };
      const created = await container.maintenances.create({
        ...(maintenance as object),
        performedAt: new Date(`${maintenance.performedAt}T00:00:00Z`),
        performedByUserId: ctx.userId,
      } as Parameters<typeof container.maintenances.create>[0]);
      const filed = await fileUnder("MAINTENANCE", created.id, files);
      const resolved = requestId ? await linkRequestToMaintenance(requestId, created.id, ctx.userId) : null;
      return {
        manutencao_id: created.id,
        gravado: await savedMaintenance(created.id),
        anexos_guardados: filed,
        ...(resolved ? { pedido_resolvido: requestId, anexos_do_pedido_copiados: resolved.copiedFiles } : {}),
        link: gestao(`manutencoes/${created.id}`),
      };
    },
  },
  {
    name: "ajustar_manutencao",
    title: "Ajustar manutenção já registrada",
    description: `Corrige ou completa uma manutenção JÁ registrada (a que você acabou de registrar, ou achada com buscar_manutencoes): manutencao_id + só os campos que mudam — data AAAA-MM-DD, tipo, serviços (substitui a lista), especificações, km (ex.: o do painel na foto), custo, quem pagou (quem_pagou), oficina, descrição, locacao_id (liga a manutenção a uma locação DO MESMO veículo = ao cliente; "nenhuma" desliga) — e anexos novos para guardar nela (anexo_id + tipo: recibo, nota-fiscal, painel-hodometro, foto…). Não troca o veículo (isso é excluir e registrar de novo, na tela). Para cobrar a manutenção do cliente, use depois lancar_debito_cliente com manutencao_id. Use em vez de dizer que não dá para alterar. ${CONFIRM_NOTE}`,
    kind: "write",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        manutencao_id: { type: "string", description: "Id da manutenção (veio de registrar_manutencao ou buscar_manutencoes)" },
        data: { type: "string", description: "AAAA-MM-DD" },
        tipo: { type: "string", enum: ["Preventiva", "Corretiva", "Revisão", "Outra"] },
        servicos: { type: "array", items: { type: "string", enum: [...MAINTENANCE_SERVICES] }, description: "A lista nova inteira" },
        especificacoes: { type: "object", description: "Por código de serviço: {\"FLUIDS\": \"Óleo 10W40\"}", additionalProperties: { type: "string" } },
        km: { type: "integer" },
        custo: { type: "number", description: "Em reais" },
        oficina: { type: "string" },
        descricao: { type: "string" },
        quem_pagou: {
          type: "string",
          enum: [...MAINTENANCE_PAID_BY],
          description: "Quem pagou a oficina: COMPANY (a empresa, padrão), CUSTOMER (o cliente, sem reembolso — ex.: óleo quando o cliente cuida do óleo) ou CUSTOMER_REIMBURSABLE (o cliente pagou e pode ser reembolsado)",
        },
        locacao_id: { type: "string", description: "Id da locação (do mesmo veículo) — ou \"nenhuma\" para desligar" },
        anexos: {
          type: "array",
          items: {
            type: "object",
            properties: { anexo_id: { type: "string" }, tipo: { type: "string", enum: [...MAINTENANCE_FILE_KINDS] } },
            required: ["anexo_id", "tipo"],
          },
        },
      },
      required: ["manutencao_id"],
    },
    async prepare(input) {
      const data = parse(adjustSchema, input);
      const current = await prisma.maintenance.findUnique({
        where: { id: data.manutencao_id },
        include: {
          vehicle: { include: VEHICLE_INCLUDE },
          rental: { select: { code: true, customer: { select: { name: true } } } },
        },
      });
      if (!current) throw new ValidationError("Manutenção não encontrada. Busque com buscar_manutencoes.");
      const unlink = data.locacao_id !== undefined && ["", "nenhuma", "null"].includes(data.locacao_id.toLowerCase());
      let nextRental: { id: string; code: string; customer: { name: string } } | null | undefined;
      if (unlink) nextRental = null;
      else if (data.locacao_id) {
        const r = await prisma.rental.findFirst({
          where: { OR: [{ id: data.locacao_id }, { code: data.locacao_id.toUpperCase() }] },
          select: { id: true, code: true, vehicleId: true, customer: { select: { name: true } } },
        });
        if (!r) throw new ValidationError("Locação não encontrada. Busque com buscar_locacoes.");
        if (r.vehicleId !== current.vehicleId) throw new ValidationError(`A ${r.code} é de outro veículo, não da ${current.vehicle.plate}.`);
        nextRental = r;
      }
      const rentalText = (r: { code: string; customer: { name: string } } | null) => (r ? `${r.code} (${r.customer.name})` : "—");
      const performedAt = data.data ? new Date(`${data.data}T00:00:00Z`) : current.performedAt;
      if (performedAt > todayCalendarInBrasilia()) throw new ValidationError("A data da manutenção está no futuro.");
      const services = data.servicos ?? current.services;
      const currentDetails = (current.serviceDetails ?? {}) as Record<string, string>;
      const details = Object.fromEntries(
        Object.entries({ ...currentDetails, ...(data.especificacoes ?? {}) }).filter(
          ([code, v]) => services.includes(code as never) && v,
        ),
      );
      const files = await checkFiles(data.anexos);
      const next = {
        type: data.tipo ?? current.type,
        performedAt: performedAt.toISOString().slice(0, 10),
        services,
        serviceDetails: Object.keys(details).length ? details : null,
        mileage: data.km ?? current.mileage,
        cost: data.custo ?? money(current.cost),
        provider: data.oficina ?? current.provider ?? "",
        description: data.descricao ?? current.description ?? "",
        paidBy: (data.quem_pagou ?? current.paidBy) as MaintenancePaidBy,
      };
      const servicesText = (list: string[], spec: Record<string, string>) =>
        list.map((s) => `${MAINTENANCE_SERVICE_LABELS[s] ?? s}${spec[s] ? ` (${spec[s]})` : ""}`).join(", ");
      const show = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : String(v));
      const changes: [string, string, string][] = [
        ["Data", show(day(current.performedAt)), show(day(performedAt))],
        ["Tipo", MAINTENANCE_TYPE_LABELS[current.type] ?? current.type, MAINTENANCE_TYPE_LABELS[next.type] ?? next.type],
        ["Serviços", servicesText(current.services, currentDetails), servicesText(services, details)],
        ["Km", show(current.mileage), show(next.mileage)],
        [
          "Custo",
          money(current.cost) != null ? brl(money(current.cost)!) : "—",
          next.cost != null ? brl(next.cost) : "—",
        ],
        ["Oficina", show(current.provider), show(next.provider)],
        ["Descrição", show(current.description), show(next.description)],
        ["Quem pagou", MAINTENANCE_PAID_BY_LABELS[current.paidBy], MAINTENANCE_PAID_BY_LABELS[next.paidBy]],
        ["Locação", rentalText(current.rental), rentalText(nextRental === undefined ? current.rental : nextRental)],
      ];
      const changed = changes.filter(([, before, after]) => before !== after);
      if (!changed.length && !files.length) throw new ValidationError("Nada muda nessa manutenção com esses dados.");
      return {
        summary: `Ajustar a manutenção de ${day(current.performedAt)} na ${current.vehicle.plate}: ${[
          ...changed.map(([field, , after]) => `${field.toLowerCase()} ${after}`),
          ...(files.length ? [`${files.length} anexo(s) novo(s)`] : []),
        ].join(", ")}`,
        details: {
          Veículo: vehicleLabel(current.vehicle),
          ...Object.fromEntries(changed.map(([field, before, after]) => [field, `${before} → ${after}`])),
          "Anexos novos": files.length ? files.map((f) => `${f.kind} (${f.filename})`).join(", ") : null,
        },
        payload: {
          id: current.id,
          maintenance: { ...next, ...(nextRental !== undefined ? { rentalId: nextRental?.id ?? null } : {}) },
          files,
        },
      };
    },
    async execute(payload) {
      const { id, maintenance, files } = payload as {
        id: string;
        maintenance: Record<string, unknown> & { performedAt: string };
        files: { id: string; kind: string }[];
      };
      await container.maintenances.update(id, {
        ...(maintenance as object),
        performedAt: new Date(`${maintenance.performedAt}T00:00:00Z`),
      } as Parameters<typeof container.maintenances.update>[1]);
      const filed = await fileUnder("MAINTENANCE", id, files);
      return { manutencao_id: id, gravado: await savedMaintenance(id), anexos_guardados: filed, link: gestao(`manutencoes/${id}`) };
    },
  },
  {
    name: "lancar_debito_cliente",
    title: "Lançar débito do cliente",
    description: `Lança um débito DO CLIENTE com a empresa (o que ele nos deve): origem (${CUSTOMER_DEBT_ORIGINS.map((o) => `${o} = ${CUSTOMER_DEBT_ORIGIN_LABELS[o]}`).join(", ")}), valor, data do fato (AAAA-MM-DD), a partir de quando abate (padrão: hoje; o débito é abatido pela parte da diária para débito e por pagamentos diretos), descrição, observações e anexos (anexo_id + tipo). Para repassar ao cliente uma conta NOSSA, passe manutencao_id (manutenção que ele deve ressarcir; o valor e a descrição vêm dela se não forem informados) ou despesa_id (despesa nossa, ex.: multa que pagamos) — o débito fica ligado a ela e depois é cobrado como qualquer outro (cobrar_saldo_devedor). Busque o cliente antes com buscar_clientes. Débito igual (mesmo cliente, origem, valor e dia) é recusado; se a pessoa disser que é outro, chame de novo com mesmo_que_pareca_repetido. Não cobra nada nem gera boleto. ${CONFIRM_NOTE}`,
    kind: "write",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        cliente_id: { type: "string" },
        origem: { type: "string", enum: [...CUSTOMER_DEBT_ORIGINS] },
        valor: { type: "number", description: "Em reais" },
        data_do_fato: { type: "string", description: "AAAA-MM-DD" },
        abater_a_partir_de: { type: "string", description: "AAAA-MM-DD (padrão: hoje)" },
        descricao: { type: "string" },
        observacoes: { type: "string" },
        anexos: {
          type: "array",
          items: {
            type: "object",
            properties: { anexo_id: { type: "string" }, tipo: { type: "string", enum: [...DEBT_FILE_KINDS] } },
            required: ["anexo_id", "tipo"],
          },
        },
        mesmo_que_pareca_repetido: { type: "boolean" },
        manutencao_id: { type: "string", description: "Manutenção nossa que o cliente vai ressarcir" },
        despesa_id: { type: "string", description: "Despesa nossa que o cliente vai ressarcir" },
        pedido_id: { type: "string", description: "Pedido de manutenção que este débito cobra do cliente (fecha o pedido)" },
      },
      required: ["cliente_id", "origem"],
    },
    async prepare(input) {
      const parsed = parse(debtSchema.extend({ valor: debtSchema.shape.valor.optional(), data_do_fato: isoDay.optional() }), input);
      const source = await debtSource(parsed.manutencao_id, parsed.despesa_id);
      const valor = parsed.valor ?? source?.amount ?? null;
      const dataDoFato = parsed.data_do_fato ?? source?.day ?? null;
      if (!valor) throw new ValidationError("Diga o valor do débito.");
      if (!dataDoFato) throw new ValidationError("Diga o dia do fato (AAAA-MM-DD).");
      const data = { ...parsed, valor, data_do_fato: dataDoFato, descricao: parsed.descricao ?? source?.description };
      const customer = await prisma.customer.findUnique({ where: { id: data.cliente_id }, select: { id: true, name: true } });
      if (!customer) throw new ValidationError("Cliente não encontrado. Busque com buscar_clientes.");
      const startsAt = data.abater_a_partir_de ?? day(todayCalendarInBrasilia())!;
      const incurredAt = new Date(`${data.data_do_fato}T00:00:00Z`);
      const existing = await prisma.customerDebt.findMany({ where: { customerId: customer.id } });
      const twin = existing.find((d) =>
        sameDebt({ origin: data.origem, amount: data.valor, incurredAt }, { origin: d.origin, amount: d.amount.toNumber(), incurredAt: d.incurredAt }),
      );
      if (twin && !data.mesmo_que_pareca_repetido) {
        throw new ValidationError(
          `${customer.name} já tem um débito igual (${CUSTOMER_DEBT_ORIGIN_LABELS[data.origem]}, ${brl(data.valor)}, ${data.data_do_fato}; id ${twin.id}). Se for mesmo outro, confirme com a pessoa e chame de novo com mesmo_que_pareca_repetido.`,
        );
      }
      const files = await checkFiles(data.anexos);
      const request = await openRequestFor(data.pedido_id);
      if (request?.customerId && request.customerId !== customer.id) {
        throw new ValidationError("O pedido de manutenção é de outro cliente.");
      }
      return {
        summary: `Lançar débito de ${customer.name}: ${CUSTOMER_DEBT_ORIGIN_LABELS[data.origem]} de ${brl(data.valor)} (fato em ${data.data_do_fato})`,
        details: {
          Cliente: customer.name,
          Origem: CUSTOMER_DEBT_ORIGIN_LABELS[data.origem],
          Valor: brl(data.valor),
          "Dia do fato": data.data_do_fato,
          "Abate a partir de": startsAt,
          Descrição: data.descricao || null,
          "Repassa a conta": source?.label ?? null,
          "Resolve o pedido": request ? `"${request.description}" de ${day(request.createdAt)}` : null,
          Observações: data.observacoes || null,
          Anexos: files.length ? files.map((f) => `${f.kind} (${f.filename})`).join(", ") : null,
          "Débitos que ele já tem": existing.length
            ? existing.map((d) => `${CUSTOMER_DEBT_ORIGIN_LABELS[d.origin]} ${brl(d.amount.toNumber())} em ${day(d.incurredAt)}`).join(" | ")
            : null,
        },
        payload: {
          customerId: customer.id,
          debt: {
            origin: data.origem,
            amount: data.valor,
            incurredAt: data.data_do_fato,
            startsAt,
            description: data.descricao ?? null,
            notes: data.observacoes ?? null,
            maintenanceId: source?.maintenanceId ?? null,
            expenseId: source?.expenseId ?? null,
          },
          files,
          requestId: request?.id ?? null,
        },
      };
    },
    async execute(payload, ctx) {
      const { customerId, debt, files, requestId } = payload as {
        customerId: string;
        debt: Parameters<typeof container.customerDebts.create>[1];
        files: { id: string; kind: string }[];
        requestId?: string | null;
      };
      const created = await container.customerDebts.create(customerId, debt, ctx.userId);
      const filed = await fileUnder("CUSTOMER_DEBT", created.id, files);
      if (requestId) await container.maintenanceRequests.linkDebt(requestId, created.id, ctx.userId);
      return {
        debito_id: created.id,
        anexos_guardados: filed,
        ...(requestId ? { pedido_resolvido: requestId } : {}),
        link: gestao(`clientes/${customerId}`),
      };
    },
  },
];
