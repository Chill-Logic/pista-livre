import { z } from "zod";
import { todayCalendarInBrasilia } from "@/core/shared/date";
import { ValidationError } from "@/core/shared/errors";
import {
  CONTEXT_LOOKBACK_DAYS,
  type ContextRecord,
  contextCandidates,
  historyKey,
} from "@/core/statements/statement-context";
import {
  STATEMENT_SOURCES,
  type StatementLine,
  type StatementSourceKind,
} from "@/core/statements/statement.entity";
import { env } from "@/infra/config/env";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import {
  MAINTENANCE_SERVICE_LABELS,
  MAINTENANCE_TYPE_LABELS,
  transactionTypeLabel,
} from "@/lib/labels";
import { type AiTool, isoDay, money, parse } from "../shared";

/**
 * Extrato bancário pelo agente (chat e MCP): exportar as planilhas do contador,
 * ler TODAS as linhas de um período e descrever os lançamentos com o que o
 * sistema já sabe (manutenções, reembolsos, contas do mês, pagamentos de dívida
 * e as descrições que já escrevemos antes). Escrever a descrição é escrita:
 * prévia + confirmação, como toda escrita da IA.
 */

const PAGE_SIZE = 100;
const DAY_MS = 86_400_000;
const spa = () => env.SPA_GESTAO_URL.replace(/\/$/, "");
/** Abre a tela do extrato e baixa a planilha guardada (precisa estar logado). */
export const statementExportLink = (id: string) =>
  `${spa()}/gestao/financeiro/extrato?baixar=${encodeURIComponent(id)}`;

/** Um CPF (formatado ou 11 dígitos seguidos) nunca sai por ferramenta. */
const maskCpf = (text: string | null | undefined) =>
  text ? text.replace(/\d{3}\.?\d{3}\.?\d{3}-?\d{2}/g, "***") : null;
const accountName = (s: StatementSourceKind) => (s === "INTER" ? "Inter" : "Asaas");
const shiftDay = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
const isoOf = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const brDay = (iso: string) => iso.split("-").reverse().join("/");
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const account = z
  .string()
  .trim()
  .transform((v) => v.toLowerCase())
  .pipe(z.enum(["asaas", "inter", "ambas"], { errorMap: () => ({ message: "use asaas, inter ou ambas" }) }));
const sourcesOf = (conta: "asaas" | "inter" | "ambas" | undefined): StatementSourceKind[] =>
  conta === "asaas" ? ["ASAAS"] : conta === "inter" ? ["INTER"] : [...STATEMENT_SOURCES];

const periodSchema = z.object({
  de: isoDay.optional(),
  ate: isoDay.optional(),
  conta: account.optional(),
});

/** de/ate validados; padrão: os últimos 30 dias até hoje (Brasília). */
function resolvePeriod(de?: string, ate?: string) {
  const today = todayCalendarInBrasilia().toISOString().slice(0, 10);
  const end = ate ?? today;
  const start = de ?? shiftDay(end, -30);
  if (start > end) throw new ValidationError("A data inicial (de) é depois da final (ate).");
  return { start, end };
}

const PERIOD_PROPS = {
  de: { type: "string", description: "Data inicial AAAA-MM-DD (padrão: 30 dias antes do fim)" },
  ate: { type: "string", description: "Data final AAAA-MM-DD, incluída (padrão: hoje)" },
  conta: { type: "string", enum: ["asaas", "inter", "ambas"], description: "Qual conta (padrão: ambas)" },
};

/** As linhas das contas pedidas, juntas e da mais recente para a mais antiga. */
async function loadLines(sources: StatementSourceKind[], period: { start: string; end: string }) {
  const views = await Promise.all(sources.map((s) => container.statements.load(s, period)));
  const lines = views
    .flatMap((v) => v.lines.map((l) => ({ ...l, source: v.source })))
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
  return { views, lines };
}

const totalsOf = (views: Awaited<ReturnType<typeof loadLines>>["views"]) =>
  views.map((v) => ({
    conta: accountName(v.source),
    entradas: v.totals.inflow,
    saidas: v.totals.outflow,
    resultado: v.totals.net,
    transferencias_internas_entrada: v.totals.internalIn,
    transferencias_internas_saida: v.totals.internalOut,
    incompleto: v.truncated,
    erro: v.error,
    avisos: v.warnings.length ? v.warnings : undefined,
  }));

/** A linha como a IA vê: com a chave (para descrever) e as duas descrições. */
const lineDto = (l: StatementLine & { source: StatementSourceKind }) => ({
  conta: accountName(l.source),
  chave: l.key,
  data: l.date,
  tipo: l.type ? transactionTypeLabel(l.type) : null,
  descricao_do_banco: maskCpf(l.originalDescription),
  nossa_descricao: maskCpf(l.note),
  sugestao_do_sistema: maskCpf(l.suggestion),
  contraparte: maskCpf(l.counterparty),
  valor: l.amount,
  saldo: l.balance,
  transferencia_interna: l.internal,
});

function page<T>(items: T[], pagina: number) {
  const totalPages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  if (pagina > totalPages) {
    throw new ValidationError(`Só há ${totalPages} página(s) neste período.`);
  }
  return {
    items: items.slice((pagina - 1) * PAGE_SIZE, pagina * PAGE_SIZE),
    pagina,
    total_paginas: totalPages,
    total: items.length,
  };
}

const pageSchema = periodSchema.extend({ pagina: z.number().int().min(1).max(1000).optional() });

// ─── o que o sistema sabe sobre um período ──────────────────────────────────

/**
 * Registros que podem explicar um lançamento do período: lidos com folga (a
 * manutenção é paga semanas depois de feita), já resumidos em português.
 */
async function contextRecords(period: { start: string; end: string }): Promise<ContextRecord[]> {
  const from = new Date(`${shiftDay(period.start, -CONTEXT_LOOKBACK_DAYS)}T00:00:00Z`);
  const to = new Date(`${shiftDay(period.end, 7)}T23:59:59Z`);
  const vehicle = { include: { model: { include: { brand: true } } } } as const;
  const vehicleText = (v: { plate: string; model: { name: string; brand: { name: string } } } | null) =>
    v ? `${v.model.brand.name} ${v.model.name} · ${v.plate}` : null;

  const [maintenances, reimbursements, expenses, debtPayments, payments, receipts] = await Promise.all([
    prisma.maintenance.findMany({
      where: { performedAt: { gte: from, lte: to }, cost: { not: null } },
      include: { vehicle, rental: { include: { customer: true } } },
    }),
    prisma.reimbursementRequest.findMany({
      where: { status: "PAID", paidAt: { gte: from, lte: to } },
      include: { customer: true, maintenance: { include: { vehicle } }, rental: true },
    }),
    prisma.expense.findMany({
      where: { status: "PAID", paidAt: { gte: from, lte: to } },
      include: { supplier: true, vehicle },
    }),
    prisma.debtPayment.findMany({
      where: { paidAt: { gte: from, lte: to } },
      include: { debt: { include: { lenders: true, vehicle } } },
    }),
    prisma.payment.findMany({
      where: { paidAt: { gte: from, lte: to }, paidValue: { not: null } },
      include: { rental: { include: { customer: true } } },
    }),
    prisma.rentReceipt.findMany({
      where: { receivedAt: { gte: from, lte: to } },
      include: { rental: { include: { customer: true } } },
    }),
  ]);

  const records: ContextRecord[] = [];
  for (const m of maintenances) {
    const services = m.services.map((s) => MAINTENANCE_SERVICE_LABELS[s] ?? s).join(", ");
    records.push({
      kind: "maintenance",
      id: m.id,
      date: isoOf(m.performedAt) as string,
      amount: money(m.cost) ?? 0,
      direction: "out",
      text: [
        `Manutenção ${(MAINTENANCE_TYPE_LABELS[m.type] ?? m.type).toLowerCase()} de ${brDay(isoOf(m.performedAt) as string)}`,
        vehicleText(m.vehicle),
        services || null,
        m.provider ? `oficina ${m.provider}` : null,
        m.description,
        m.performedByCustomerId ? "paga pelo locatário" : null,
        m.rental ? `locação ${m.rental.code} (${m.rental.customer.name})` : null,
      ]
        .filter(Boolean)
        .join(" · "),
    });
  }
  for (const r of reimbursements) {
    const maint = r.maintenance;
    records.push({
      kind: "reimbursement",
      id: r.id,
      date: isoOf(r.paidAt) as string,
      amount: money(r.paidAmount) ?? money(r.amount) ?? 0,
      direction: "out",
      text: [
        `Reembolso pago a ${r.customer.name}`,
        r.rental ? `locação ${r.rental.code}` : null,
        maint
          ? `referente à manutenção de ${brDay(isoOf(maint.performedAt) as string)} (${vehicleText(maint.vehicle) ?? ""}${maint.description ? `, ${maint.description}` : ""})`
          : `motivo: ${r.reason}`,
      ]
        .filter(Boolean)
        .join(" · "),
    });
  }
  for (const e of expenses) {
    records.push({
      kind: "expense",
      id: e.id,
      date: isoOf(e.paidAt) as string,
      amount: money(e.amount) ?? 0,
      direction: "out",
      text: [
        `Conta do mês ${isoOf(e.competence)?.slice(0, 7).split("-").reverse().join("/")}`,
        e.supplier?.name ?? e.description,
        vehicleText(e.vehicle),
        e.notes,
      ]
        .filter(Boolean)
        .join(" · "),
    });
  }
  for (const p of debtPayments) {
    const lenders = p.debt.lenders.map((l) => l.name).join(", ");
    records.push({
      kind: "debt_payment",
      id: p.id,
      date: isoOf(p.paidAt) as string,
      amount: money(p.amount) ?? 0,
      direction: "out",
      text: [
        `Pagamento de dívida${lenders ? ` com ${lenders}` : ""}`,
        vehicleText(p.debt.vehicle),
        p.notes,
      ]
        .filter(Boolean)
        .join(" · "),
    });
  }
  for (const p of payments) {
    records.push({
      kind: "payment",
      id: p.id,
      date: isoOf(p.paidAt) as string,
      amount: money(p.paidValue) ?? 0,
      direction: "in",
      text: [
        `Cobrança recebida${p.label ? `: ${p.label}` : ""}`,
        p.rental ? `locação ${p.rental.code} (${p.rental.customer.name})` : null,
      ]
        .filter(Boolean)
        .join(" · "),
    });
  }
  for (const r of receipts) {
    records.push({
      kind: "rent_receipt",
      id: r.id,
      date: isoOf(r.receivedAt) as string,
      amount: money(r.amount) ?? 0,
      direction: "in",
      text: `Pix de aluguel registrado na locação ${r.rental.code} (${r.rental.customer.name})${r.notes ? ` · ${r.notes}` : ""}`,
    });
  }
  return records.filter((r) => r.amount > 0);
}

const KIND_LABELS: Record<ContextRecord["kind"], string> = {
  maintenance: "manutenção",
  reimbursement: "reembolso",
  expense: "conta do mês",
  debt_payment: "pagamento de dívida",
  payment: "cobrança",
  rent_receipt: "pix de aluguel",
};

// ─── ferramentas ─────────────────────────────────────────────────────────────

const exportSchema = z.object({ de: isoDay, ate: isoDay, conta: account.optional() });

const describeItem = z.object({
  conta: z
    .string()
    .trim()
    .transform((v) => v.toLowerCase())
    .pipe(z.enum(["asaas", "inter"], { errorMap: () => ({ message: "use asaas ou inter" }) })),
  chave: z.string().trim().min(1).max(300),
  data: isoDay,
  descricao: z.string().trim().max(500),
});
const describeSchema = z.object({ lancamentos: z.array(describeItem).min(1).max(100) });

type DescribePayload = {
  items: {
    source: StatementSourceKind;
    key: string;
    legacyKey: string | null;
    note: string;
    date: string | null;
    amount: number;
    originalDescription: string;
  }[];
};

export const STATEMENT_TOOLS: AiTool[] = [
  {
    name: "exportar_extrato",
    title: "Exportar extrato (planilha)",
    savesRecord: true,
    description:
      "Gera as planilhas .xlsx do extrato para o contador — as MESMAS da tela Financeiro › Extrato › Exportar: TODOS os lançamentos do período (sem limite de linhas), com a nossa descrição ao lado da do banco, a coluna de transferência interna, o saldo e o fechamento do período. Uma planilha por conta. Fica salva no histórico de exportações como feita por \"<pessoa> através do Agente de IA\" e devolve o link para baixar (abre o sistema, que baixa o arquivo; precisa estar logado). Use para \"me manda o extrato de outubro\", \"extrato de 05/10 a 20/10\", \"extrato dos últimos 30 dias\": converta o período em de/ate (mês = do dia 1 ao último dia). Mande o(s) link(s) e os totais que vierem prontos — não some nada.",
    kind: "read",
    channels: ["chat", "mcp"],
    defaultOff: true,
    inputSchema: {
      type: "object",
      properties: PERIOD_PROPS,
      required: ["de", "ate"],
    },
    async run(input, ctx) {
      const { de, ate, conta } = parse(exportSchema, input);
      const { start, end } = resolvePeriod(de, ate);
      const user = await prisma.user.findUnique({ where: { id: ctx.userId }, select: { name: true } });
      const { exports, failures } = await container.statements.export({
        sources: sourcesOf(conta),
        period: { start, end },
        userId: ctx.userId,
        userName: `${user?.name ?? "Alguém"} através do Agente de IA`,
      });
      const { views } = await loadLines(
        exports.map((e) => e.source),
        { start, end },
      );
      return {
        periodo: { de: start, ate: end },
        planilhas: exports.map((e) => ({
          conta: accountName(e.source),
          arquivo: e.fileName,
          lancamentos: e.rowCount,
          link_para_baixar: statementExportLink(e.id),
        })),
        totais: totalsOf(views),
        falhas: failures.map((f) => ({ conta: accountName(f.source), erro: f.message })),
      };
    },
  },
  {
    name: "extrato_completo",
    title: "Extrato completo (todas as linhas)",
    description:
      "TODOS os lançamentos do extrato (Asaas e/ou Inter) no período, 100 por página, da mais recente para a mais antiga: chave (para descrever), data, tipo, descrição do banco, a NOSSA descrição, contraparte, valor (negativo = saída), saldo e se é transferência entre as nossas contas; mais os totais prontos por conta. Quando a pessoa pedir o extrato inteiro, percorra todas as páginas (total_paginas). Para mandar o arquivo, use exportar_extrato.",
    kind: "read",
    channels: ["chat", "mcp"],
    defaultOff: true,
    inputSchema: {
      type: "object",
      properties: { ...PERIOD_PROPS, pagina: { type: "integer", description: "Página, a partir de 1 (padrão: 1)" } },
    },
    async run(input) {
      const { de, ate, conta, pagina } = parse(pageSchema, input);
      const period = resolvePeriod(de, ate);
      const { views, lines } = await loadLines(sourcesOf(conta), period);
      const p = page(lines, pagina ?? 1);
      return {
        periodo: { de: period.start, ate: period.end },
        contas: totalsOf(views),
        pagina: p.pagina,
        total_paginas: p.total_paginas,
        total_de_movimentos: p.total,
        movimentos: p.items.map(lineDto),
      };
    },
  },
  {
    name: "contexto_para_descrever_extrato",
    title: "Contexto para descrever o extrato",
    description:
      "Para escrever a NOSSA descrição dos lançamentos do extrato. Devolve as linhas do período (por padrão só as que ainda não têm descrição nossa, 100 por página) e, para cada uma: (1) o que o sistema registrou com o MESMO valor perto daquela data — manutenção (custo, veículo, oficina, se foi paga pelo locatário), reembolso pago, conta do mês paga, pagamento de dívida (parcela de financiamento), cobrança recebida e pix de aluguel registrado; e (2) como JÁ descrevemos lançamentos parecidos (mesma contraparte/natureza) antes. Com isso, proponha descrições curtas e específicas (ex.: \"Reembolso a Fulano referente à manutenção de 12/10 da CG 160 ABC1D23 — troca de óleo\", \"Parcela do financiamento Yamaha · ABC1D23\") e grave com descrever_lancamentos. Candidato não é certeza: com mais de um candidato ou nenhum, diga a dúvida em vez de inventar.",
    kind: "read",
    channels: ["chat", "mcp"],
    defaultOff: true,
    inputSchema: {
      type: "object",
      properties: {
        ...PERIOD_PROPS,
        so_sem_descricao: { type: "boolean", description: "Só as linhas ainda sem a nossa descrição (padrão: true)" },
        pagina: { type: "integer", description: "Página, a partir de 1 (padrão: 1)" },
      },
    },
    async run(input) {
      const parsed = parse(pageSchema.extend({ so_sem_descricao: z.boolean().optional() }), input);
      const period = resolvePeriod(parsed.de, parsed.ate);
      const [{ lines }, records, history] = await Promise.all([
        loadLines(sourcesOf(parsed.conta), period),
        contextRecords(period),
        container.statements.describedNotes(),
      ]);
      const byHistory = new Map<string, typeof history>();
      for (const h of history) {
        if (!h.originalDescription) continue;
        const key = historyKey(h.originalDescription);
        const list = byHistory.get(key) ?? [];
        if (list.length < 3) list.push(h);
        byHistory.set(key, list);
      }
      const wanted = parsed.so_sem_descricao === false ? lines : lines.filter((l) => !l.note);
      const p = page(wanted, parsed.pagina ?? 1);
      return {
        periodo: { de: period.start, ate: period.end },
        pagina: p.pagina,
        total_paginas: p.total_paginas,
        total_de_linhas: p.total,
        linhas: p.items.map((l) => ({
          ...lineDto(l),
          registros_do_sistema: contextCandidates(l, records).map((r) => ({
            tipo: KIND_LABELS[r.kind],
            data: r.date,
            dias_de_diferenca: r.daysApart,
            resumo: maskCpf(r.text),
          })),
          como_ja_descrevemos: (byHistory.get(historyKey(l.originalDescription)) ?? []).map((h) => ({
            data: h.transactionDate,
            valor: h.amount,
            descricao: maskCpf(h.note),
          })),
        })),
      };
    },
  },
];

/** Escrita: a nossa descrição dos lançamentos (prévia + confirmação). */
export const STATEMENT_WRITE_TOOLS: AiTool[] = [
  {
    name: "descrever_lancamentos",
    title: "Descrever lançamentos do extrato",
    description:
      "Grava a NOSSA descrição em lançamentos do extrato (a coluna \"Descrição\" da tela e da planilha do contador; a do banco nunca muda). Até 100 de uma vez: conta (asaas/inter), chave e data (como vieram de extrato_completo ou contexto_para_descrever_extrato) e o texto. Descrição vazia apaga a nossa. Não grava na hora: devolve uma prévia com cada linha (data, valor, descrição do banco, antes → depois) e só grava depois que a pessoa confirmar.",
    kind: "write",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        lancamentos: {
          type: "array",
          maxItems: 100,
          items: {
            type: "object",
            properties: {
              conta: { type: "string", enum: ["asaas", "inter"] },
              chave: { type: "string" },
              data: { type: "string", description: "AAAA-MM-DD do lançamento" },
              descricao: { type: "string", description: "Nossa descrição (vazia = apagar)" },
            },
            required: ["conta", "chave", "data", "descricao"],
          },
        },
      },
      required: ["lancamentos"],
    },
    async prepare(input) {
      const { lancamentos } = parse(describeSchema, input);
      const items: DescribePayload["items"] = [];
      const preview: Record<string, string> = {};
      for (const source of STATEMENT_SOURCES) {
        const wanted = lancamentos.filter((l) => l.conta === (source === "INTER" ? "inter" : "asaas"));
        if (!wanted.length) continue;
        const dates = wanted.map((w) => w.data).sort();
        const view = await container.statements.load(source, { start: dates[0], end: dates[dates.length - 1] });
        if (view.error) throw new ValidationError(`${accountName(source)}: ${view.error}`);
        // The old composite key still finds its line (an older conversation may carry it).
        const byKey = new Map(view.lines.map((l) => [l.key, l]));
        for (const l of view.lines) if (l.legacyKey && !byKey.has(l.legacyKey)) byKey.set(l.legacyKey, l);
        for (const w of wanted) {
          const line = byKey.get(w.chave);
          if (!line) {
            throw new ValidationError(
              `Lançamento não encontrado no ${accountName(source)} em ${brDay(w.data)} (chave ${w.chave}): use a chave e a data como vieram do extrato.`,
            );
          }
          items.push({
            source,
            key: line.key,
            legacyKey: line.legacyKey,
            note: w.descricao,
            date: line.date,
            amount: line.amount,
            originalDescription: line.originalDescription,
          });
          const label = `${accountName(source)} · ${line.date ? brDay(line.date) : "?"} · ${brl(line.amount)} · ${maskCpf(line.originalDescription)}`;
          preview[label] = `${line.note ? `"${maskCpf(line.note)}" → ` : ""}${w.descricao ? `"${w.descricao}"` : "(apagar a nossa descrição)"}`;
        }
      }
      return {
        summary: `Descrever ${items.length} lançamento${items.length > 1 ? "s" : ""} do extrato`,
        details: preview,
        payload: { items } satisfies DescribePayload,
      };
    },
    async execute(payload, ctx) {
      const { items } = payload as DescribePayload;
      for (const item of items) {
        await container.statements.saveNote({
          source: item.source,
          transactionKey: item.key,
          legacyKey: item.legacyKey ?? null,
          note: item.note,
          transactionDate: item.date,
          amount: item.amount,
          originalDescription: item.originalDescription,
          userId: ctx.userId,
        });
      }
      return { descritos: items.length };
    },
  },
];
