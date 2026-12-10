import type { Prisma } from "@prisma/client";
import { calendarDateOf } from "@/core/payments/overdue";
import { overduePaymentWhere } from "@/infra/db/payment-where";
import { z } from "zod";
import { debtPlanDto, toDebtListDto } from "@/app/api/v1/debts/debt-dto";
import { loadBalances } from "@/app/api/v1/finance/balances-dto";
import {
  customerResults,
  delinquencyRate,
  isOverdue,
  sumMoney,
  summarizeCharges,
  type ChargeFact,
  type CustomerAmount,
} from "@/core/analytics/customer-result";
import { lendersLabel, summarizeDebts, type DebtsSummary } from "@/core/debts/debt.entity";
import {
  MANUAL_PROVIDER,
  paymentAmounts,
  type Payment,
  type PaymentPurpose,
  type PaymentStatus,
} from "@/core/payments/payment.entity";
import type { PaymentMethod } from "@/core/ports/payment-gateway.port";
import { rentSituation, type TodayCycleState } from "@/core/rentals/rent-situation";
import { todayCalendarInBrasilia } from "@/core/shared/date";
import { isDomainError, ValidationError } from "@/core/shared/errors";
import { addMonths, currentMonthKey, monthStart } from "@/core/shared/month";
import { STATEMENT_SOURCES } from "@/core/statements/statement.entity";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import {
  AI_PROVIDER_LABELS,
  AI_SESSION_TYPE_LABELS,
  DEBT_INSTALLMENT_STATUS_LABELS,
  DEBT_KIND_LABELS,
  EXPENSE_KIND_LABELS,
  EXPENSE_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_PURPOSE_LABELS,
  PAYMENT_STATUS_LABELS,
  RATE_PERIOD_LABELS,
  RENTAL_STATUS_LABELS,
  customerDebtOriginLabel,
  transactionTypeLabel,
} from "@/lib/labels";
import { rentDiscountsFor } from "@/lib/rent-discounts";
import { customerNotFound } from "../fuzzy-fallback";
import {
  type AiTool,
  LIST_LIMIT,
  VEHICLE_INCLUDE,
  byIdOrCode,
  day,
  isoDay,
  isoMonth,
  label,
  parse,
  vehicleLabel,
} from "../shared";

const STATEMENT_LIMIT = 50;
const MONTH_ITEMS_LIMIT = 60;
const CUSTOMER_RESULT_LIMIT = 20;
const DAY_MS = 86_400_000;

// ─── helpers ─────────────────────────────────────────────────────────────────

/** A CPF (formatted or 11 digits in a row) never leaves through a tool. */
const maskCpf = (text: string | null | undefined) =>
  text ? text.replace(/\d{3}\.?\d{3}\.?\d{3}-?\d{2}/g, "***") : null;

const lastDayOf = (month: string) =>
  new Date(monthStart(addMonths(month, 1)).getTime() - DAY_MS).toISOString().slice(0, 10);

type DayRange = { from: string | null; to: string | null };

/** `de`/`ate` validated; the defaults come from the caller. */
function period(de: string | undefined, ate: string | undefined, fallback: DayRange): DayRange {
  const from = de ?? fallback.from;
  const to = ate ?? fallback.to;
  if (from && to && from > to) throw new ValidationError("A data inicial (de) é depois da final (ate).");
  return { from, to };
}

/** Days `YYYY-MM-DD` → a Prisma date range (end day included). */
function dateRange(p: DayRange): { gte?: Date; lt?: Date } | undefined {
  if (!p.from && !p.to) return undefined;
  return {
    ...(p.from ? { gte: new Date(`${p.from}T00:00:00Z`) } : {}),
    ...(p.to ? { lt: new Date(new Date(`${p.to}T00:00:00Z`).getTime() + DAY_MS) } : {}),
  };
}

/** Our charges as counted in the metrics: reached the gateway or born manual. */
const COUNTED_CHARGES: Prisma.PaymentWhereInput = {
  OR: [{ externalId: { not: null } }, { provider: MANUAL_PROVIDER }],
};

const PAYMENT_ROW_INCLUDE = { rental: { select: { code: true, customerId: true } } } as const;
type PaymentRow = Prisma.PaymentGetPayload<{ include: typeof PAYMENT_ROW_INCLUDE }>;

/** Same mapping as the payment repository (so `paymentAmounts` sees what the screens see). */
function toPayment(row: PaymentRow): Payment {
  return {
    id: row.id,
    rentalId: row.rentalId,
    provider: row.provider,
    externalId: row.externalId,
    externalReference: row.externalReference,
    purpose: row.purpose as PaymentPurpose,
    label: row.label,
    method: row.method as PaymentMethod,
    status: row.status as PaymentStatus,
    amount: row.amount.toNumber(),
    dueDate: row.dueDate,
    referenceDate: row.referenceDate,
    invoiceUrl: row.invoiceUrl,
    customerId: row.customerId,
    finePercent: row.finePercent != null ? row.finePercent.toNumber() : null,
    interestPercent: row.interestPercent != null ? row.interestPercent.toNumber() : null,
    paidValue: row.paidValue ? row.paidValue.toNumber() : null,
    netValue: row.netValue ? row.netValue.toNumber() : null,
    paidAt: row.paidAt,
    settledByReceipt: row.settledByReceipt,
    acceptsCard: row.acceptsCard,
    cardInstallments: row.cardInstallments,
    cardPassFees: row.cardPassFees,
    cardPassInstallmentFee: row.cardPassInstallmentFee,
    cardPassAnticipation: row.cardPassAnticipation,
    createdAt: row.createdAt,
  };
}

const ownerOf = (row: PaymentRow) => row.customerId ?? row.rental?.customerId ?? null;

const chargeFact = (row: PaymentRow): ChargeFact => ({
  customerId: ownerOf(row),
  status: row.status,
  amount: row.amount.toNumber(),
  paidValue: row.paidValue ? row.paidValue.toNumber() : null,
  dueDate: row.dueDate,
  paidAt: row.paidAt,
});

async function customerNames(ids: (string | null)[]) {
  const unique = [...new Set(ids.filter((v): v is string => !!v))];
  if (unique.length === 0) return new Map<string, string>();
  const rows = await prisma.customer.findMany({ where: { id: { in: unique } }, select: { id: true, name: true } });
  return new Map(rows.map((c) => [c.id, c.name]));
}

async function vehicleLabels(ids: (string | null)[]) {
  const unique = [...new Set(ids.filter((v): v is string => !!v))];
  if (unique.length === 0) return new Map<string, string>();
  const rows = await prisma.vehicle.findMany({ where: { id: { in: unique } }, include: VEHICLE_INCLUDE });
  return new Map(rows.map((v) => [v.id, vehicleLabel(v)]));
}

/** Customers out of the metrics (test data): the totals skip their charges. */
async function excludedCustomerIds() {
  const rows = await prisma.customer.findMany({ where: { excludeFromMetrics: true }, select: { id: true } });
  return new Set(rows.map((c) => c.id));
}

/** Charges due OR paid in the period (all of them without a period). */
function chargesTouching(p: DayRange) {
  const range = dateRange(p);
  return prisma.payment.findMany({
    where: { AND: [COUNTED_CHARGES, range ? { OR: [{ dueDate: range }, { paidAt: range }] } : {}] },
    include: PAYMENT_ROW_INCLUDE,
  });
}

function chargeAmounts(c: Payment, discount = 0) {
  const a = paymentAmounts(c, new Date(), discount);
  return {
    valor: a.amount,
    valor_original: a.principal,
    multa_e_juros: a.surcharge,
    faltou_pagar: a.shortfall,
    desconto: a.discount,
    pago: a.isPaid,
  };
}

const chargeState = (c: Payment, today: Date) =>
  isOverdue(c, today) ? "Vencido" : label(PAYMENT_STATUS_LABELS, c.status);

const debtSummaryOut = (s: DebtsSummary) => ({
  emprestado: s.borrowed,
  juros: s.interest,
  total_a_pagar: s.total,
  ja_pago: s.paid,
  falta_pagar: s.outstanding,
  quantidade: s.count,
  em_aberto: s.openCount,
  vencidas: s.overdueCount,
  valor_vencido: s.overdueAmount,
});

const TODAY_CYCLE_LABELS: Record<TodayCycleState, string> = {
  PAID: "Pago",
  PARTIAL: "Pago em parte",
  OPEN: "Em aberto",
  UPCOMING: "Ainda não venceu",
  WAIVED: "Abonado",
  NONE: "Hoje não cobra (dia sem cobrança ou locação encerrada)",
};

/** "Did they pay today's? How many days late?" for one rental, from the server's day ledger. */
export async function rentSituationOf(rental: { id: string; code: string; status: string }) {
  const base = { locacao_id: rental.id, locacao: rental.code, situacao_da_locacao: label(RENTAL_STATUS_LABELS, rental.status) };
  try {
    const model = await container.rentStatements.buildModel(rental.id, { mode: "OLDEST" }, customerDebtOriginLabel);
    const today = todayCalendarInBrasilia();
    const s = rentSituation(model.statement, today);
    return {
      ...base,
      cliente: model.customerName,
      veiculo: `${model.vehicleLabel} · ${model.plate}`,
      hoje: day(today),
      ciclo_de_hoje: {
        situacao: TODAY_CYCLE_LABELS[s.todayCycle.state],
        periodicidade: label(RATE_PERIOD_LABELS, s.todayCycle.period),
        de: day(s.todayCycle.start),
        ate: day(s.todayCycle.end),
        vencimento: day(s.todayCycle.due),
        valor: s.todayCycle.amount,
        pago: s.todayCycle.paid,
        falta: s.todayCycle.missing,
      },
      ultimo_pagamento: s.lastPayment ? { data: day(s.lastPayment.at), valor: s.lastPayment.amount } : null,
      dias_em_atraso: s.daysLate,
      atrasado_desde: day(s.lateSince),
      ciclos_em_atraso: s.lateCycles,
      valor_em_atraso: s.overdueAmount,
      saldo_devedor_total: s.balance,
      credito: s.credit,
      pago_ate: day(model.statement.paidThrough),
      proximo_vencimento: day(s.nextDue) ?? (s.todayCycle.period === "DAILY" ? "diária: vence todo dia que cobra" : null),
      debitos_do_cliente: model.debts.filter((x) => x.balance > 0).map((x) => ({ debito: x.label, saldo: x.balance })),
    };
  } catch (error) {
    if (isDomainError(error) && error.code === "VALIDATION_ERROR") {
      return { ...base, aviso: "Esta locação ainda não tem extrato de aluguel (nenhuma cobrança de aluguel)." };
    }
    throw error;
  }
}

// ─── schemas ─────────────────────────────────────────────────────────────────

const periodInput = z.object({ de: isoDay.optional(), ate: isoDay.optional() });
const monthInput = z.object({ mes: isoMonth.optional() });
const chargesInput = periodInput.extend({
  locacao: z.string().trim().max(60).optional(),
  cliente: z.string().trim().max(80).optional(),
  situacao: z.enum(["PENDING", "OVERDUE", "RECEIVED", "CONFIRMED", "REFUNDED", "FAILED"]).optional(),
});
const debtsInput = z.object({
  busca: z.string().trim().max(80).optional(),
  veiculo: z.string().trim().max(60).optional(),
  situacao: z.enum(["aberta", "atrasada", "quitada"]).optional(),
});
const customerResultInput = periodInput.extend({ limite: z.number().int().min(1).max(50).optional() });
const rentSituationInput = z
  .object({ locacao: z.string().trim().max(60).optional(), cliente: z.string().trim().max(60).optional() })
  .refine((v) => v.locacao || v.cliente, "informe locacao ou cliente");

const PERIOD_PROPS = {
  de: { type: "string", description: "Data inicial AAAA-MM-DD" },
  ate: { type: "string", description: "Data final AAAA-MM-DD (incluída)" },
};
const MONTH_PROPS = { mes: { type: "string", description: "Mês AAAA-MM" } };
const ID_INPUT = (description: string) => ({
  type: "object" as const,
  properties: { id: { type: "string", description } },
  required: ["id"],
});

/** Financeiro (chat + MCP), read only: charges, delinquency, the company's debts, the month's bills, the bank statement and the AI usage. Never moves money. */
export const FINANCE_TOOLS: AiTool[] = [
  {
    name: "resumo_financeiro",
    title: "Resumo financeiro",
    description:
      "Use para \"qual o faturamento\", \"quanto recebemos\", \"quanto está em aberto/atrasado\" num período. Devolve os totais JÁ CALCULADOS pelo servidor (não some nada): faturado (valor original das cobranças que vencem no período), recebido (o que foi pago no período), em aberto e em atraso (valor original, sem multa/juros), com as quantidades. de/ate AAAA-MM-DD; padrão: o mês atual. Depois: buscar_cobrancas para o detalhe, inadimplencia para quem está devendo.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: { type: "object", properties: PERIOD_PROPS },
    async run(input) {
      const { de, ate } = parse(periodInput, input);
      const month = currentMonthKey();
      const p = period(de, ate, { from: `${month}-01`, to: lastDayOf(month) });
      const [rows, excluded] = await Promise.all([chargesTouching(p), excludedCustomerIds()]);
      const facts = rows.map(chargeFact).filter((f) => !f.customerId || !excluded.has(f.customerId));
      const t = summarizeCharges(facts, p, todayCalendarInBrasilia());
      return {
        periodo: { de: p.from, ate: p.to },
        faturado: t.billed,
        cobrancas_faturadas: t.billedCount,
        recebido: t.received,
        cobrancas_recebidas: t.receivedCount,
        em_aberto: t.open,
        cobrancas_em_aberto: t.openCount,
        em_atraso: t.overdue,
        cobrancas_em_atraso: t.overdueCount,
        observacao:
          "Valores originais (sem multa/juros). Faturado e em aberto contam pelo vencimento; recebido, pela data do pagamento. Clientes fora das métricas não entram.",
      };
    },
  },
  {
    name: "saldo_em_caixa",
    title: "Saldo em caixa",
    description:
      "Use para \"quanto temos em caixa\". Saldo agora em cada conta (Asaas e banco Inter) e o consolidado, já somado pelo servidor. Conta não configurada ou fora do ar aparece como indisponível.",
    kind: "read",
    channels: ["chat", "mcp"],
    defaultOff: true,
    inputSchema: { type: "object", properties: {} },
    async run() {
      const b = await loadBalances();
      const unavailable = "indisponível (integração não configurada ou fora do ar)";
      return {
        asaas: b.asaas ?? unavailable,
        banco_inter: b.bank ?? unavailable,
        consolidado: b.consolidated ?? "nenhuma conta respondeu",
      };
    },
  },
  {
    name: "buscar_cobrancas",
    title: "Buscar cobranças",
    description:
      "Lista cobranças (até 20, vencimento mais recente primeiro): valor (devido hoje com multa/juros, ou o que foi pago), valor original, vencimento, situação, finalidade, cliente e locação. Filtros: locacao (id ou código LOC-…), cliente (id ou parte do nome), situacao (PENDING, OVERDUE = vencida — inclui pendente com vencimento passado —, RECEIVED, CONFIRMED, REFUNDED, FAILED), de/ate (vencimento, AAAA-MM-DD). Depois: ver_cobranca {id} para o detalhe de uma. NÃO some a lista: totais em resumo_financeiro; dias de atraso do aluguel em situacao_do_aluguel. A soma das cobranças em aberto NÃO é o saldo devedor (o extrato considera abonos, dias sem cobrança e descontos): para \"quanto fulano deve\" use debitos_do_cliente.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        locacao: { type: "string", description: "Id ou código da locação (LOC-…)" },
        cliente: { type: "string", description: "Id ou parte do nome do cliente" },
        situacao: { type: "string", description: "PENDING, OVERDUE, RECEIVED, CONFIRMED, REFUNDED ou FAILED" },
        ...PERIOD_PROPS,
      },
    },
    async run(input) {
      const q = parse(chargesInput, input);
      const p = period(q.de, q.ate, { from: null, to: null });
      const today = todayCalendarInBrasilia();
      const where: Prisma.PaymentWhereInput[] = [];
      if (q.locacao) {
        const rentals = await prisma.rental.findMany({
          where: { OR: [{ id: q.locacao }, { code: q.locacao.toUpperCase() }] },
          select: { id: true },
        });
        if (rentals.length === 0) throw new ValidationError("Locação não encontrada.");
        where.push({ rentalId: { in: rentals.map((r) => r.id) } });
      }
      if (q.cliente) {
        const customers = await prisma.customer.findMany({
          where: { OR: [{ id: q.cliente }, { name: { contains: q.cliente, mode: "insensitive" } }] },
          select: { id: true },
          take: 50,
        });
        // Said another way ("William" for Willamys): the closest, to offer.
        if (customers.length === 0) return customerNotFound(q.cliente);
        const ids = customers.map((c) => c.id);
        where.push({ OR: [{ customerId: { in: ids } }, { rental: { customerId: { in: ids } } }] });
      }
      if (q.situacao === "OVERDUE") {
        where.push(overduePaymentWhere(calendarDateOf(today)));
      } else if (q.situacao) {
        where.push({ status: q.situacao });
      }
      const range = dateRange(p);
      if (range) where.push({ dueDate: range });

      const rows = await prisma.payment.findMany({
        where: { AND: where },
        include: PAYMENT_ROW_INCLUDE,
        orderBy: [{ dueDate: "desc" }, { createdAt: "desc" }],
        take: LIST_LIMIT,
      });
      const payments = rows.map(toPayment);
      const [names, discounts] = await Promise.all([customerNames(rows.map(ownerOf)), rentDiscountsFor(payments)]);
      return rows.map((row, i) => {
        const c = payments[i];
        const owner = ownerOf(row);
        return {
          id: c.id,
          descricao: c.label ?? label(PAYMENT_PURPOSE_LABELS, c.purpose),
          finalidade: label(PAYMENT_PURPOSE_LABELS, c.purpose),
          situacao: chargeState(c, today),
          vencimento: day(c.dueDate),
          pago_em: day(c.paidAt),
          ...chargeAmounts(c, discounts.get(c.id)),
          cliente: owner ? (names.get(owner) ?? null) : null,
          locacao: row.rental?.code ?? null,
        };
      });
    },
  },
  {
    name: "ver_cobranca",
    title: "Ver cobrança",
    description:
      "Detalhe de uma cobrança pelo id (pegue em buscar_cobrancas): valores calculados pelo servidor (devido hoje com multa/juros ou pago, original, faltou pagar, desconto), multa e juros contratados, vencimento, vigência, forma, canal (Asaas ou fora do Asaas), a baixa (quanto, quando, se veio de pix registrado na locação), link da fatura, cliente, locação e quantos anexos tem. Nota fiscal não vem aqui (fica no Asaas).",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: ID_INPUT("Id da cobrança"),
    async run(input) {
      const { id } = parse(byIdOrCode, input);
      const row = await prisma.payment.findUnique({ where: { id }, include: PAYMENT_ROW_INCLUDE });
      if (!row) throw new ValidationError("Cobrança não encontrada.");
      const c = toPayment(row);
      const owner = ownerOf(row);
      const [names, discounts, attachments] = await Promise.all([
        customerNames([owner]),
        rentDiscountsFor([c]),
        container.documents.listByOwnerIds("PAYMENT", [c.id]),
      ]);
      return {
        id: c.id,
        descricao: c.label ?? label(PAYMENT_PURPOSE_LABELS, c.purpose),
        finalidade: label(PAYMENT_PURPOSE_LABELS, c.purpose),
        situacao: chargeState(c, todayCalendarInBrasilia()),
        forma_de_pagamento: label(PAYMENT_METHOD_LABELS, c.method),
        canal: c.provider === MANUAL_PROVIDER ? "Fora do Asaas (manual)" : "Asaas",
        vencimento: day(c.dueDate),
        referente_a: day(c.referenceDate),
        ...chargeAmounts(c, discounts.get(c.id)),
        multa_percentual: c.finePercent,
        juros_ao_mes_percentual: c.interestPercent,
        baixa: c.paidAt
          ? {
              valor_pago: c.paidValue,
              valor_liquido: c.netValue,
              pago_em: day(c.paidAt),
              por_pix_registrado: c.settledByReceipt,
            }
          : null,
        link_da_fatura: c.invoiceUrl,
        cliente: owner ? { id: owner, nome: names.get(owner) ?? null } : null,
        locacao: row.rental ? { id: c.rentalId, codigo: row.rental.code } : null,
        anexos: attachments.length,
        criada_em: day(c.createdAt),
      };
    },
  },
  {
    name: "situacao_do_aluguel",
    title: "Situação do aluguel",
    description:
      "Use para \"fulano já pagou a diária/semana de hoje?\", \"quantos dias fulano está atrasado?\", \"quanto falta pagar do aluguel?\". Responde pelo RAZÃO DE DIAS do servidor (o mesmo do extrato do aluguel: considera abonos, dias sem cobrança, descontos, ciclos diário/semanal/mensal e pré/pós-pago) — NUNCA conte dias nem some pela lista de cobranças. Devolve: o ciclo de hoje (pago, em parte, em aberto ou ainda não venceu), último pagamento (data e valor), dias em atraso e desde quando, valor em atraso (só ciclos vencidos antes de hoje), saldo devedor total (inclui o que vence hoje), pago até, próximo vencimento e os débitos do cliente em aberto. Informe locacao (id ou código LOC-…) ou cliente (id — pegue em buscar_clientes; usa as locações ATIVAS dele).",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        locacao: { type: "string", description: "Id ou código da locação (LOC-…)" },
        cliente: { type: "string", description: "Id do cliente (usa as locações ativas dele)" },
      },
    },
    async run(input) {
      const q = parse(rentSituationInput, input);
      const rentals = await prisma.rental.findMany({
        where: q.locacao
          ? { OR: [{ id: q.locacao }, { code: q.locacao.toUpperCase() }] }
          : { customerId: q.cliente, status: "ACTIVE" },
        select: { id: true, code: true, status: true },
        orderBy: { startDate: "desc" },
        take: 5,
      });
      if (rentals.length === 0) {
        throw new ValidationError(q.locacao ? "Locação não encontrada." : "Este cliente não tem locação ativa.");
      }
      return { locacoes: await Promise.all(rentals.map(rentSituationOf)) };
    },
  },
  {
    name: "inadimplencia",
    title: "Inadimplência",
    description:
      "Use para \"quem está devendo\", \"inadimplência\". Resumo pronto do servidor (vencido em aberto e a vencer em valor original, taxa de inadimplência em %, pagas com atraso, vencido por finalidade) e quem está em atraso agora (até 20, do maior para o menor) com o valor original e o devido hoje com multa/juros como a gestão mostra. Depois: buscar_cobrancas {cliente, situacao: OVERDUE} para as cobranças de alguém, ou situacao_do_aluguel para os dias de atraso do aluguel.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: { type: "object", properties: {} },
    async run() {
      const [stats, toCollect] = await Promise.all([
        container.billing.getDelinquencyStats(),
        container.billing.listChargesToCollect(),
      ]);
      const today = todayCalendarInBrasilia();
      const owedToday = new Map<string, number[]>();
      for (const c of toCollect) {
        if (!c.customerId || !isOverdue(c.payment, today)) continue;
        owedToday.set(c.customerId, [...(owedToday.get(c.customerId) ?? []), paymentAmounts(c.payment).amount]);
      }
      return {
        vencido_em_aberto: { valor_original: stats.overdue.amount, cobrancas: stats.overdue.count },
        a_vencer: { valor: stats.pending.amount, cobrancas: stats.pending.count },
        taxa_de_inadimplencia_percentual: delinquencyRate(stats.overdue.amount, stats.pending.amount),
        pagas_com_atraso: {
          quantidade: stats.paid.lateCount,
          de_um_total_de_pagas: stats.paid.count,
          media_de_dias_de_atraso: Math.round(stats.paid.avgDaysLate),
        },
        vencido_por_finalidade: stats.overdueByPurpose.map((x) => ({
          finalidade: label(PAYMENT_PURPOSE_LABELS, x.purpose),
          valor_original: x.amount,
          cobrancas: x.count,
        })),
        em_atraso: stats.delinquentCustomers.slice(0, LIST_LIMIT).map((x) => {
          const owed = owedToday.get(x.customerId);
          return {
            cliente_id: x.customerId,
            cliente: x.name,
            cobrancas: x.count,
            valor_original: x.amount,
            devido_hoje_com_multa_e_juros: owed ? sumMoney(owed) : null,
          };
        }),
        total_de_inadimplentes: stats.delinquentCustomers.length,
      };
    },
  },
  {
    name: "buscar_dividas",
    title: "Buscar dívidas da empresa",
    description:
      "Use para \"dívidas\", \"quanto devemos\", \"quanto falta pagar do veículo X\" (antes: buscar_veiculos para achar o veículo). As dívidas DA EMPRESA (empréstimos e financiamentos que nós devemos) com os totais prontos do servidor: de todas e, havendo filtro, só das filtradas (emprestado, juros, total, já pago, falta pagar, vencidas) — use esses totais, não some a lista. Filtros: busca (credor ou observação), veiculo (id ou placa), situacao (aberta, atrasada, quitada). Até 20 na lista. Depois: ver_divida {id} para parcelas e pagamentos.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        busca: { type: "string", description: "Nome do credor ou texto da observação" },
        veiculo: { type: "string", description: "Id ou placa do veículo" },
        situacao: { type: "string", description: "aberta, atrasada ou quitada" },
      },
    },
    async run(input) {
      const q = parse(debtsInput, input);
      const today = todayCalendarInBrasilia();
      const { debts, summary } = await container.debts.listWithSummary();
      let vehicleIds: Set<string> | null = null;
      if (q.veiculo) {
        const plate = q.veiculo.replace(/[^A-Za-z0-9]/g, "");
        const vehicles = await prisma.vehicle.findMany({
          where: {
            OR: [{ id: q.veiculo }, ...(plate ? [{ plate: { contains: plate, mode: "insensitive" as const } }] : [])],
          },
          select: { id: true },
        });
        if (vehicles.length === 0) throw new ValidationError("Veículo não encontrado.");
        vehicleIds = new Set(vehicles.map((v) => v.id));
      }
      const text = q.busca?.toLowerCase();
      const rows = debts
        .map((debt) => ({ debt, dto: toDebtListDto(debt, today) }))
        .filter(({ debt, dto }) => {
          if (vehicleIds && (!debt.vehicleId || !vehicleIds.has(debt.vehicleId))) return false;
          if (text && !`${dto.lendersLabel} ${debt.notes ?? ""}`.toLowerCase().includes(text)) return false;
          if (q.situacao === "quitada" && !dto.balance.settled) return false;
          if (q.situacao === "aberta" && dto.balance.settled) return false;
          if (q.situacao === "atrasada" && !dto.overdue) return false;
          return true;
        });
      const page = rows.slice(0, LIST_LIMIT);
      const vehicles = await vehicleLabels(page.map((r) => r.debt.vehicleId));
      return {
        totais_de_todas: debtSummaryOut(summary),
        totais_do_filtro: q.busca || q.veiculo || q.situacao ? debtSummaryOut(summarizeDebts(rows.map((r) => r.debt))) : null,
        dividas: page.map(({ debt, dto }) => ({
          id: debt.id,
          credor: dto.lendersLabel,
          tipo: label(DEBT_KIND_LABELS, debt.kind),
          veiculo: debt.vehicleId ? (vehicles.get(debt.vehicleId) ?? null) : null,
          situacao: dto.status.label,
          emprestado: debt.principal,
          total_a_pagar: dto.balance.total,
          ja_pago: dto.balance.paid,
          falta_pagar: dto.balance.outstanding,
          parcelas: debt.installments,
          parcelas_restantes: dto.remainingInstallments,
          parcela_mensal: dto.monthlyCost,
          proximo_vencimento: day(dto.nextDueDate),
          conta_como_custo: debt.countsAsCost,
        })),
        total_na_lista: rows.length,
      };
    },
  },
  {
    name: "ver_divida",
    title: "Ver dívida da empresa",
    description:
      "Detalhe de uma dívida da empresa pelo id (pegue em buscar_dividas): credor, veículo, juros contratados, saldo calculado pelo servidor (total, já pago, falta pagar, multa paga, descontos), o plano de parcelas (vencimento, valor, quanto já cobriu, quanto falta, situação) e os pagamentos feitos.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: ID_INPUT("Id da dívida"),
    async run(input) {
      const { id } = parse(byIdOrCode, input);
      const debt = await container.debts.getById(id).catch((error) => {
        if (isDomainError(error) && error.code === "NOT_FOUND") throw new ValidationError("Dívida não encontrada.");
        throw error;
      });
      const today = todayCalendarInBrasilia();
      const dto = toDebtListDto(debt, today);
      const vehicles = await vehicleLabels([debt.vehicleId]);
      return {
        id: debt.id,
        credor: lendersLabel(debt.lenders),
        tipo: label(DEBT_KIND_LABELS, debt.kind),
        veiculo: debt.vehicleId ? (vehicles.get(debt.vehicleId) ?? null) : null,
        situacao: dto.status.label,
        conta_como_custo: debt.countsAsCost,
        emprestado: debt.principal,
        juros_percentual: debt.interestPercent,
        juros_periodo: debt.interestPeriod,
        pego_em: day(debt.borrowedAt),
        primeiro_vencimento: day(debt.dueDate),
        parcelas: debt.installments,
        saldo: {
          total_a_pagar: dto.balance.total,
          juros: dto.balance.interest,
          ja_pago: dto.balance.paid,
          saiu_do_caixa: dto.balance.disbursed,
          multa_paga: dto.balance.surcharge,
          descontos: dto.balance.discount,
          falta_pagar: dto.balance.outstanding,
          quitada: dto.balance.settled,
        },
        proximo_vencimento: day(dto.nextDueDate),
        parcela_mensal: dto.monthlyCost,
        plano: debtPlanDto(debt, today).map((i) => ({
          parcela: i.number,
          vencimento: day(i.dueDate),
          valor: i.amount,
          pago: i.paid,
          falta: i.due,
          situacao: label(DEBT_INSTALLMENT_STATUS_LABELS, i.status),
        })),
        pagamentos: debt.payments.map((p) => ({
          valor: p.amount,
          multa: p.surcharge,
          desconto: p.discount,
          pago_em: day(p.paidAt),
          observacao: p.notes,
        })),
        observacoes: debt.notes,
      };
    },
  },
  {
    name: "contas_do_mes",
    title: "Contas do mês",
    description:
      "Use para \"o que temos que pagar esse mês?\". As contas da empresa no mês — custos fixos, parcelas de dívidas e avulsas — com previsto, valor registrado, vencimento e situação (pago, em aberto, pago em parte, sem cobrança) de cada uma, os totais prontos do servidor (previsto, pago, em aberto) e os meses anteriores que ficaram em aberto. mes = AAAA-MM (padrão: o atual). Use os totais, não some os itens. Para uma parcela de dívida, chame ver_divida com o id da dívida.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: { type: "object", properties: MONTH_PROPS },
    async run(input) {
      const { mes } = parse(monthInput, input);
      const r = await container.expenses.month(mes ?? currentMonthKey());
      return {
        mes: r.month,
        totais: { previsto: r.totals.expected, pago: r.totals.paid, em_aberto: r.totals.open },
        itens: r.items.slice(0, MONTH_ITEMS_LIMIT).map((i) => ({
          descricao: i.description,
          tipo: label(EXPENSE_KIND_LABELS, i.kind),
          fornecedor: i.supplier?.name ?? null,
          veiculo: i.vehicle ? `${i.vehicle.label} · ${i.vehicle.plate}` : null,
          divida: i.debt
            ? { id: i.debt.id, nome: i.debt.label, parcela: `${i.debt.installment}/${i.debt.installments}` }
            : null,
          previsto: i.expected,
          valor_registrado: i.amount,
          vencimento: day(i.dueDate),
          situacao: label(EXPENSE_STATUS_LABELS, i.status),
          pago_em: day(i.paidAt),
        })),
        total_de_itens: r.items.length,
        meses_anteriores_em_aberto: r.pendingBefore.map((m) => ({ mes: m.month, contas: m.count, valor: m.amount })),
      };
    },
  },
  {
    name: "extrato_bancario",
    title: "Extrato bancário",
    description:
      "Resumo do extrato das contas (Asaas e Inter), o mesmo da tela Financeiro › Extrato: os 50 movimentos mais recentes (para TODAS as linhas use extrato_completo; para mandar a planilha, exportar_extrato), com data, conta, tipo, descrição, contraparte, valor (negativo = saída) e se é transferência entre as nossas contas. Traz os totais do período por conta prontos do servidor (entradas, saídas, resultado, sem as transferências internas) — use-os, não some os movimentos. de/ate AAAA-MM-DD; padrão: os últimos 30 dias. Conta fora do ar vem com o erro, sem derrubar a outra.",
    kind: "read",
    channels: ["chat", "mcp"],
    defaultOff: true,
    inputSchema: { type: "object", properties: PERIOD_PROPS },
    async run(input) {
      const { de, ate } = parse(periodInput, input);
      const today = todayCalendarInBrasilia();
      const p = period(de, ate, {
        from: new Date(today.getTime() - 30 * DAY_MS).toISOString().slice(0, 10),
        to: today.toISOString().slice(0, 10),
      });
      const start = p.from as string;
      const end = p.to ?? today.toISOString().slice(0, 10);
      const views = await Promise.all(STATEMENT_SOURCES.map((s) => container.statements.load(s, { start, end })));
      const accountName = (s: string) => (s === "INTER" ? "Inter" : "Asaas");
      const lines = views
        .flatMap((v) => v.lines.map((l) => ({ ...l, source: v.source })))
        .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
      return {
        periodo: { de: start, ate: end },
        contas: views.map((v) => ({
          conta: accountName(v.source),
          entradas: v.totals.inflow,
          saidas: v.totals.outflow,
          resultado: v.totals.net,
          transferencias_internas_entrada: v.totals.internalIn,
          transferencias_internas_saida: v.totals.internalOut,
          incompleto: v.truncated,
          erro: v.error,
        })),
        movimentos: lines.slice(0, STATEMENT_LIMIT).map((l) => ({
          data: l.date,
          conta: accountName(l.source),
          tipo: l.type ? transactionTypeLabel(l.type) : null,
          descricao: maskCpf(l.note ?? l.suggestion ?? l.originalDescription),
          contraparte: maskCpf(l.counterparty),
          valor: l.amount,
          transferencia_interna: l.internal,
        })),
        total_de_movimentos: lines.length,
      };
    },
  },
  {
    name: "uso_da_ia",
    title: "Uso da IA",
    description:
      "Custo e chamadas da IA do sistema no mês (chat do editor e \"Personalizar com IA\"; o MCP externo não entra), em dólares, prontos do servidor: totais, por tarefa, por modelo, por pessoa e a tendência dos últimos 6 meses. mes = AAAA-MM (padrão: o atual).",
    kind: "read",
    channels: ["chat", "mcp"],
    defaultOff: true,
    inputSchema: { type: "object", properties: MONTH_PROPS },
    async run(input, ctx) {
      // Same rule as GET /api/v1/ai-usage: what everyone spent is the admin's.
      await container.users.requireAdmin(ctx.userId, "Só administradores veem o uso da IA");
      const { mes } = parse(monthInput, input);
      const s = await container.aiUsage.summary(mes ?? currentMonthKey());
      return {
        mes: s.month,
        custo_usd: s.totals.costUsd,
        chamadas: s.totals.calls,
        tokens: {
          entrada: s.totals.inputTokens,
          saida: s.totals.outputTokens,
          cache_lido: s.totals.cacheReadTokens,
          cache_criado: s.totals.cacheCreationTokens,
        },
        por_tarefa: s.bySession.map((x) => ({
          tarefa: label(AI_SESSION_TYPE_LABELS, x.key),
          chamadas: x.calls,
          custo_usd: x.costUsd,
        })),
        por_modelo: s.byModel.map((x) => ({
          modelo: x.key,
          provedor: label(AI_PROVIDER_LABELS, x.label),
          chamadas: x.calls,
          custo_usd: x.costUsd,
        })),
        por_pessoa: s.byUser.map((x) => ({ pessoa: x.label ?? "Sem usuário", chamadas: x.calls, custo_usd: x.costUsd })),
        ultimos_meses: s.months.map((m) => ({ mes: m.month, chamadas: m.calls, custo_usd: m.costUsd })),
      };
    },
  },
  {
    name: "resultado_por_cliente",
    title: "Resultado por cliente",
    description:
      "Use para \"qual cliente deu mais prejuízo\" ou \"quem dá mais resultado\". Por cliente, calculado pelo servidor: recebido no período, a vencer, em atraso (valor original), saldo dos débitos do cliente (sinistro, avaria… hoje), custo das manutenções pagas pela empresa nas locações dele e reembolsos pagos a ele. resultado = recebido − manutenções − reembolsos − aluguel em atraso (quem usa o veículo e não paga é prejuízo); resultado_em_caixa = só o dinheiro que entrou e saiu; os débitos do cliente (sinistro, avaria, multa) aparecem à parte em saldo_de_debitos, fora do resultado, porque o conserto já entra como manutenção. ainda_deve = em atraso + saldo de débitos. Ordenado do PIOR ao melhor (menor resultado; empate: quem ainda deve mais). de/ate AAAA-MM-DD (padrão: todo o histórico); limite padrão 20 (máx. 50). Depois: ver_cliente, buscar_cobrancas {cliente} ou situacao_do_aluguel {cliente}.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        ...PERIOD_PROPS,
        limite: { type: "number", description: "Quantos clientes (1 a 50, padrão 20)" },
      },
    },
    async run(input) {
      const q = parse(customerResultInput, input);
      const p = period(q.de, q.ate, { from: null, to: null });
      const range = dateRange(p);
      const [customers, chargeRows, debtOwners, maintenances, reimbursements] = await Promise.all([
        prisma.customer.findMany({
          where: { excludeFromMetrics: false, isTest: false },
          select: { id: true, name: true },
        }),
        chargesTouching(p),
        prisma.customerDebt.findMany({ distinct: ["customerId"], select: { customerId: true } }),
        prisma.maintenance.findMany({
          where: {
            rentalId: { not: null },
            performedByCustomerId: null, // the customer's own goes through a reimbursement
            cost: { not: null },
            ...(range ? { performedAt: range } : {}),
          },
          select: { cost: true, rental: { select: { customerId: true } } },
        }),
        prisma.reimbursementRequest.findMany({
          where: { status: "PAID", ...(range ? { paidAt: range } : {}) },
          select: { customerId: true, amount: true, paidAmount: true },
        }),
      ]);
      const inScope = new Set(customers.map((c) => c.id));
      const debtBalances: CustomerAmount[] = await Promise.all(
        debtOwners
          .filter((d) => inScope.has(d.customerId))
          .map(async (d) => ({
            customerId: d.customerId,
            amount: (await container.customerDebts.overview(d.customerId)).totalBalance,
          })),
      );
      const rows = customerResults({
        customers,
        charges: chargeRows.map(chargeFact),
        debtBalances,
        maintenanceCosts: maintenances.flatMap((m) =>
          m.rental && m.cost ? [{ customerId: m.rental.customerId, amount: m.cost.toNumber() }] : [],
        ),
        reimbursements: reimbursements.map((r) => ({
          customerId: r.customerId,
          amount: (r.paidAmount ?? r.amount).toNumber(),
        })),
        period: p,
        today: todayCalendarInBrasilia(),
      });
      return {
        periodo: { de: p.from, ate: p.to },
        clientes: rows.slice(0, q.limite ?? CUSTOMER_RESULT_LIMIT).map((r) => ({
          cliente_id: r.customerId,
          cliente: r.name,
          recebido: r.received,
          a_vencer: r.toComeDue,
          em_atraso: r.overdue,
          saldo_de_debitos: r.debtBalance,
          custo_manutencoes: r.maintenanceCost,
          reembolsos: r.reimbursed,
          resultado: r.result,
          resultado_em_caixa: r.cashResult,
          ainda_deve: r.stillOwed,
        })),
        total_de_clientes: rows.length,
        observacao:
          "Recebido conta pela data do pagamento; em atraso/a vencer pelo vencimento; manutenções pela data em que foram feitas (só as pagas pela empresa); reembolsos pela data do pagamento. Saldo de débitos é o de hoje. Clientes de teste e fora das métricas não entram.",
      };
    },
  },
];
