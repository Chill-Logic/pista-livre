import { z } from "zod";
import { EXPENSE_PAYMENT_METHODS } from "@/core/shared/currency";
import { todayCalendarInBrasilia } from "@/core/shared/date";
import { ValidationError } from "@/core/shared/errors";
import { env } from "@/infra/config/env";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { EXPENSE_PAYMENT_METHOD_LABELS } from "@/lib/labels";
import { SIMILAR_WINDOW_DAYS, similarExpense } from "../duplicates";
import { type AiTool, VEHICLE_INCLUDE, day, isoDay, money, parse, vehicleLabel } from "../shared";
import { checkFiles, fileList, fileUnder } from "./maintenance-write";

const gestao = (path: string) => `${env.SPA_GESTAO_URL.replace(/\/$/, "")}/gestao/${path}`;
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Document categories (slugs from seed-config, owner EXPENSE) a file may go under. */
const EXPENSE_FILE_KINDS = ["comprovante", "boleto", "nota-fiscal", "recibo", "outro"] as const;

const PAYMENT_BY_WORD: Record<string, (typeof EXPENSE_PAYMENT_METHODS)[number]> = {
  pix: "PIX",
  boleto: "BOLETO",
  dinheiro: "CASH",
  transferencia: "TRANSFER",
  transferência: "TRANSFER",
  ted: "TRANSFER",
};
const paymentMethod = z
  .string()
  .trim()
  .transform((v) =>
    (EXPENSE_PAYMENT_METHODS as readonly string[]).includes(v.toUpperCase()) ? v.toUpperCase() : PAYMENT_BY_WORD[v.toLowerCase()] ?? v,
  )
  .pipe(z.enum(EXPENSE_PAYMENT_METHODS, { errorMap: () => ({ message: `use ${EXPENSE_PAYMENT_METHODS.join(", ")}` }) }));

const expenseSchema = z.object({
  veiculo: z.string().trim().min(1).max(60),
  descricao: z.string().trim().min(1, "diga o que foi a despesa").max(200),
  valor: z.number().positive().max(1_000_000),
  /** Payment day (paid) or the day it is due (open). */
  data: isoDay,
  pago: z.boolean().default(true),
  forma_pagamento: paymentMethod.optional(),
  observacoes: z.string().trim().max(2000).optional(),
  anexos: fileList(EXPENSE_FILE_KINDS),
  mesmo_que_pareca_repetida: z.boolean().optional(),
});

const fixedPaySchema = z.object({
  custo: z.string().trim().min(1).max(80),
  mes: z.string().trim().regex(/^\d{4}-\d{2}$/, "mês no formato AAAA-MM"),
  data_pagamento: isoDay,
  valor: z.number().positive().max(1_000_000).optional(),
  veiculo: z.string().trim().min(1).max(60).optional(),
  forma_pagamento: paymentMethod.optional(),
  observacoes: z.string().trim().max(2000).optional(),
  anexos: fileList(EXPENSE_FILE_KINDS),
});

/** A fixed cost (supplier) by id or name — one, or the candidates to ask about. */
async function findFixedCost(term: string) {
  const byId = await prisma.supplier.findUnique({ where: { id: term } });
  if (byId) return [byId];
  return prisma.supplier.findMany({
    where: { name: { contains: term, mode: "insensitive" } },
    orderBy: [{ active: "desc" }, { name: "asc" }],
    take: 6,
  });
}

/**
 * Pays (gives "baixa" on) a FIXED cost's month — the accountant, the tracker,
 * a vehicle's insurance — with the receipt. Same record the "Contas do mês"
 * screen writes: creates the month as PAID, or marks the existing one PAID.
 */
const PAY_FIXED_COST_TOOL: AiTool = {
  name: "pagar_custo_fixo",
  title: "Dar baixa em custo fixo do mês",
  description: `Dá baixa (marca como PAGA) na conta do mês de um CUSTO FIXO da empresa — contador, rastreador, seguro, aluguel do ponto — com o comprovante. Campos: custo (nome ou id, ex.: "MZ2 Consultoria"), mes AAAA-MM a que a conta se refere, data_pagamento AAAA-MM-DD, valor em reais (padrão: o valor que já está no mês ou o valor mensal do custo — se o comprovante mostra outro, passe o do comprovante), veiculo (placa; só quando o custo é cobrado por veículo), forma_pagamento (${EXPENSE_PAYMENT_METHODS.join(", ")}), observacoes e anexos (comprovante, boleto, nota-fiscal, recibo: anexo_id + tipo). Se o mês já está pago, recusa. Despesa avulsa de veículo é lancar_despesa. Não grava na hora: devolve uma prévia, e a ação só acontece depois que a pessoa confirmar.`,
  kind: "write",
  channels: ["chat", "mcp"],
  inputSchema: {
    type: "object",
    properties: {
      custo: { type: "string", description: "Nome ou id do custo fixo" },
      mes: { type: "string", description: "AAAA-MM: mês a que a conta se refere" },
      data_pagamento: { type: "string", description: "AAAA-MM-DD" },
      valor: { type: "number", description: "Em reais (padrão: o do mês / o mensal do custo)" },
      veiculo: { type: "string", description: "Placa — só para custo cobrado por veículo" },
      forma_pagamento: { type: "string", enum: [...EXPENSE_PAYMENT_METHODS] },
      observacoes: { type: "string" },
      anexos: {
        type: "array",
        items: {
          type: "object",
          properties: { anexo_id: { type: "string" }, tipo: { type: "string", enum: [...EXPENSE_FILE_KINDS] } },
          required: ["anexo_id", "tipo"],
        },
      },
    },
    required: ["custo", "mes", "data_pagamento"],
  },
  async prepare(input) {
    const data = parse(fixedPaySchema, input);
    const found = await findFixedCost(data.custo);
    if (found.length === 0) throw new ValidationError("Custo fixo não encontrado. Veja os nomes com buscar_custos_fixos.");
    if (found.length > 1) {
      throw new ValidationError(
        `Mais de um custo com esse nome: ${found.map((f) => `${f.name} (id ${f.id})`).join(", ")}. Pergunte qual e chame de novo com o id.`,
      );
    }
    const [supplier] = found;
    const paidAt = new Date(`${data.data_pagamento}T00:00:00Z`);
    if (paidAt > todayCalendarInBrasilia()) throw new ValidationError("O pagamento não pode ser no futuro.");

    let vehicle = null as Awaited<ReturnType<typeof findVehicle>>;
    if (supplier.scope === "VEHICLE" && supplier.billing === "PER_VEHICLE") {
      if (!data.veiculo) throw new ValidationError(`${supplier.name} é cobrado por veículo: diga de qual veículo é a conta.`);
      vehicle = await findVehicle(data.veiculo);
      if (!vehicle) throw new ValidationError("Veículo não encontrado. Busque com buscar_veiculos.");
    }
    const competence = new Date(`${data.mes}-01T00:00:00Z`);
    const existing = await prisma.expense.findFirst({
      where: { supplierId: supplier.id, vehicleId: vehicle?.id ?? null, competence },
    });
    if (existing?.status === "PAID") {
      throw new ValidationError(
        `A conta de ${data.mes} de ${supplier.name} já está paga (${brl(money(existing.amount) ?? 0)} em ${day(existing.paidAt)}; id ${existing.id}). Para corrigir, edite na tela Contas do mês.`,
      );
    }
    if (supplier.currency !== "BRL" && !data.valor) {
      throw new ValidationError(`${supplier.name} é em ${supplier.currency}: diga quanto saiu em reais.`);
    }
    const linked = vehicle
      ? await prisma.vehicleSupplier.findFirst({ where: { supplierId: supplier.id, vehicleId: vehicle.id } })
      : null;
    const amount =
      data.valor ?? money(existing?.amount) ?? money(linked?.monthlyAmount) ?? money(supplier.monthlyAmount) ?? 0;
    if (!(amount > 0)) throw new ValidationError("Diga o valor pago.");
    const files = await checkFiles(data.anexos);
    const method = data.forma_pagamento ? EXPENSE_PAYMENT_METHOD_LABELS[data.forma_pagamento] ?? data.forma_pagamento : null;
    return {
      summary: `Dar baixa em ${supplier.name} de ${data.mes}${vehicle ? ` (${vehicle.plate})` : ""}: ${brl(amount)} pago em ${day(paidAt)}${method ? ` por ${method.toLowerCase()}` : ""}${files.length ? `, com ${files.length} anexo(s)` : ""}`,
      details: {
        "Custo fixo": supplier.name,
        Mês: data.mes,
        Veículo: vehicle ? vehicleLabel(vehicle) : null,
        Valor: brl(amount),
        "Pago em": day(paidAt),
        "Forma de pagamento": method,
        Observações: data.observacoes || null,
        Anexos: files.length ? files.map((f) => `${f.kind} (${f.filename})`).join(", ") : null,
        Situação: existing
          ? "O mês já estava lançado em aberto: passa a pago"
          : "O mês ainda não tinha lançamento: entra já pago",
      },
      payload: {
        existingId: existing?.id ?? null,
        expense: {
          supplierId: supplier.id,
          vehicleId: vehicle?.id ?? null,
          month: data.mes,
          amount,
          status: "PAID",
          paidAt: data.data_pagamento,
          notes: data.observacoes ?? existing?.notes ?? null,
          ...(supplier.currency !== "BRL" ? { foreignAmount: money(existing?.foreignAmount) ?? null } : {}),
          ...(data.forma_pagamento ? { paymentMethod: data.forma_pagamento, paymentCardId: null } : {}),
        },
        files,
      },
    };
  },
  async execute(payload, ctx) {
    const { existingId, expense, files } = payload as {
      existingId: string | null;
      expense: Parameters<typeof container.expenses.create>[0];
      files: { id: string; kind: string }[];
    };
    const saved = existingId
      ? await container.expenses.update(existingId, expense)
      : await container.expenses.create(expense, ctx.userId);
    const filed = await fileUnder("EXPENSE", saved.id, files);
    return { despesa_id: saved.id, anexos_guardados: filed, link: gestao("financeiro") };
  },
};

function findVehicle(term: string) {
  const plate = term.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return prisma.vehicle.findFirst({ where: { OR: [{ id: term }, { plate }] }, include: VEHICLE_INCLUDE });
}

/**
 * A one-off expense of a vehicle, written by the AI (chat + MCP): what the
 * company paid that is not a service on the vehicle — the insurance
 * inspection, a fee, a document. Before it, the only write tool with a cost
 * was registrar_manutencao, and the AI forced these into maintenances.
 */
export const EXPENSE_WRITE_TOOLS: AiTool[] = [
  {
    name: "lancar_despesa",
    title: "Lançar despesa do veículo",
    description: `Lança uma despesa AVULSA de um veículo — o que a empresa pagou que NÃO é serviço no veículo: vistoria do seguro, taxa, documento, despachante, guincho, multa paga pela empresa. Serviço no veículo (óleo, peça, conserto, revisão) é registrar_manutencao. Campos: veiculo (placa ou id), descricao (o que foi, ex.: "Vistoria para o seguro"), valor em reais, data AAAA-MM-DD (do pagamento; se ainda não foi pago, pago=false e a data é o vencimento), forma_pagamento (${EXPENSE_PAYMENT_METHODS.join(", ")}), observacoes (ex.: para quem foi o pix) e anexos (comprovante, recibo, nota-fiscal, boleto: anexo_id + tipo). O valor vem do que a pessoa disse ou do comprovante (um pix citado na conversa serve); nunca invente. Antes de propor, procura no veículo uma despesa avulsa com o mesmo valor: no mesmo dia recusa; até ${SIMILAR_WINDOW_DAYS} dias mostra na prévia — se a pessoa disser que é outra, chame de novo com mesmo_que_pareca_repetida. Custo fixo (seguro mensal, rastreador) não é por aqui: esse já tem lançamento por mês na tela Financeiro. Não grava na hora: devolve uma prévia, e a ação só acontece depois que a pessoa confirmar.`,
    kind: "write",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        veiculo: { type: "string", description: "Placa ou id" },
        descricao: { type: "string", description: "O que foi, ex.: Vistoria para o seguro" },
        valor: { type: "number", description: "Em reais" },
        data: { type: "string", description: "AAAA-MM-DD: dia do pagamento (ou do vencimento, se pago=false)" },
        pago: { type: "boolean", description: "Já foi pago (padrão: sim)" },
        forma_pagamento: { type: "string", enum: [...EXPENSE_PAYMENT_METHODS] },
        observacoes: { type: "string" },
        anexos: {
          type: "array",
          items: {
            type: "object",
            properties: { anexo_id: { type: "string" }, tipo: { type: "string", enum: [...EXPENSE_FILE_KINDS] } },
            required: ["anexo_id", "tipo"],
          },
        },
        mesmo_que_pareca_repetida: { type: "boolean", description: "Só depois que a pessoa confirmar que não é a mesma despesa" },
      },
      required: ["veiculo", "descricao", "valor", "data"],
    },
    async prepare(input) {
      const data = parse(expenseSchema, input);
      const plate = data.veiculo.toUpperCase().replace(/[^A-Z0-9]/g, "");
      const vehicle = await prisma.vehicle.findFirst({
        where: { OR: [{ id: data.veiculo }, { plate }] },
        include: VEHICLE_INCLUDE,
      });
      if (!vehicle) throw new ValidationError("Veículo não encontrado. Busque com buscar_veiculos.");
      const when = new Date(`${data.data}T00:00:00Z`);
      if (data.pago && when > todayCalendarInBrasilia()) throw new ValidationError("O pagamento não pode ser no futuro.");

      // One-off expenses only (a fixed cost has its own monthly record).
      const nearby = await prisma.expense.findMany({
        where: {
          vehicleId: vehicle.id,
          supplierId: null,
          OR: [
            {
              paidAt: {
                gte: new Date(when.getTime() - SIMILAR_WINDOW_DAYS * 86_400_000),
                lte: new Date(when.getTime() + SIMILAR_WINDOW_DAYS * 86_400_000),
              },
            },
            { paidAt: null, createdAt: { gte: new Date(Date.now() - SIMILAR_WINDOW_DAYS * 86_400_000) } },
          ],
        },
      });
      const matches = nearby
        .map((x) => ({
          x,
          kind: similarExpense({ paidAt: when, amount: data.valor }, { paidAt: x.paidAt ?? x.createdAt, amount: money(x.amount) ?? 0 }),
        }))
        .filter((m) => m.kind);
      const exact = matches.find((m) => m.kind === "exact");
      if (exact && !data.mesmo_que_pareca_repetida) {
        throw new ValidationError(
          `Já existe uma despesa de ${brl(data.valor)} neste veículo em ${day(exact.x.paidAt ?? exact.x.createdAt)} ("${exact.x.description ?? "sem descrição"}", id ${exact.x.id}). Se for mesmo outra, confirme com a pessoa e chame de novo com mesmo_que_pareca_repetida.`,
        );
      }
      const files = await checkFiles(data.anexos);
      const method = data.forma_pagamento ? EXPENSE_PAYMENT_METHOD_LABELS[data.forma_pagamento] ?? data.forma_pagamento : null;
      return {
        summary: `Lançar despesa de ${brl(data.valor)} na ${vehicle.plate}: ${data.descricao}${data.pago ? `, paga em ${day(when)}` : `, em aberto (vence ${day(when)})`}${method ? ` por ${method.toLowerCase()}` : ""}${files.length ? `, com ${files.length} anexo(s)` : ""}`,
        details: {
          Veículo: vehicleLabel(vehicle),
          Despesa: data.descricao,
          Valor: brl(data.valor),
          Situação: data.pago ? `Paga em ${day(when)}` : `Em aberto, vence ${day(when)}`,
          "Forma de pagamento": method,
          Observações: data.observacoes || null,
          Anexos: files.length ? files.map((f) => `${f.kind} (${f.filename})`).join(", ") : null,
          "Atenção — parecidas já lançadas": matches.length
            ? matches
                .map(({ x }) => `${day(x.paidAt ?? x.createdAt)} · ${brl(money(x.amount) ?? 0)} · ${x.description ?? "sem descrição"} (id ${x.id})`)
                .join(" | ")
            : null,
        },
        payload: {
          expense: {
            vehicleId: vehicle.id,
            month: data.data.slice(0, 7),
            description: data.descricao,
            amount: data.valor,
            status: data.pago ? "PAID" : "OPEN",
            paidAt: data.pago ? data.data : null,
            notes: data.observacoes ?? null,
            paymentMethod: data.forma_pagamento ?? null,
          },
          files,
        },
      };
    },
    async execute(payload, ctx) {
      const { expense, files } = payload as {
        expense: Parameters<typeof container.expenses.create>[0];
        files: { id: string; kind: string }[];
      };
      const created = await container.expenses.create({ ...expense, supplierId: null }, ctx.userId);
      const filed = await fileUnder("EXPENSE", created.id, files);
      return { despesa_id: created.id, anexos_guardados: filed, link: gestao("financeiro") };
    },
  },
  PAY_FIXED_COST_TOOL,
];
