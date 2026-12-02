import { z } from "zod";
import { AI_GAP_METHOD, AI_GAP_REASONS } from "@/core/ai-tools/ai-tool.entity";
import { ForbiddenError, ValidationError } from "@/core/shared/errors";
import { env } from "@/infra/config/env";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { formatDateTime } from "@/lib/format";
import { type AiTool, isoDay, parse } from "../shared";

export const GUIDE_TOOL = "guiar_na_tela";
const GUIDE_KINDS = ["mostrar_origem", "ensinar_preencher"] as const;
const guide = z.object({ ajuda: z.enum(GUIDE_KINDS) });

/**
 * "como você sabe?", "de onde tirou isso?", "onde acho isso?", "me mostra":
 * the person asked where the data is — the card shows even if the AI forgot
 * to call guiar_na_tela.
 */
const ASKS_WHERE =
  /(como (voce|vc|tu) (sabe|soube|descobriu)|de onde (voce |vc )?(tirou|veio|vem|saiu)|onde (eu |que eu )?(acho|acha|encontro|vejo|fica|esta|consulto)|me mostr[ae]|mostra (pra|para) mim|qual (e |eh )?a fonte)/i;

export function asksWhere(message: string): boolean {
  // Accents off: "você"/"voce", "está"/"esta".
  return ASKS_WHERE.test(message.normalize("NFD").replace(/\p{M}/gu, ""));
}

/** What the person asked for in this answer (the chat reads the call). */
export function guideRequested(calls: { tool: string; input: unknown }[]) {
  const asked = calls
    .filter((c) => c.tool === GUIDE_TOOL)
    .map((c) => guide.safeParse(c.input))
    .flatMap((r) => (r.success ? [r.data.ajuda] : []));
  return { sources: asked.includes("mostrar_origem"), fill: asked.includes("ensinar_preencher") };
}

export const CHOICES_TOOL = "oferecer_opcoes";
const choices = z.object({
  pergunta: z.string().trim().min(1).max(200),
  opcoes: z.array(z.string().trim().min(1).max(120)).min(2).max(6),
});

/** The options the AI offered in this answer (the last call wins). */
export function choicesOffered(calls: { tool: string; input: unknown }[]) {
  const last = [...calls].reverse().find((c) => c.tool === CHOICES_TOOL);
  const parsed = last ? choices.safeParse(last.input) : null;
  return parsed?.success ? { question: parsed.data.pergunta, options: parsed.data.opcoes } : null;
}

const gap = z.object({
  pergunta: z.string().trim().min(1).max(2000),
  motivo: z.enum(AI_GAP_REASONS),
  detalhe: z.string().trim().max(2000).optional(),
});

/**
 * What people asked and no tool could answer: the AI reports it, and the
 * admin reads it in Auditoria › Lacunas to know what to build or grant.
 * Everyone has it; it only writes to the audit (the runner records the input).
 */
export const GAP_TOOLS: AiTool[] = [
  {
    name: CHOICES_TOOL,
    title: "Oferecer opções",
    description:
      "Quando o pedido não está claro ou a busca trouxe nomes parecidos (\"Will\" pode ser Willamys ou William; \"o veículo vermelho\" pode ser dois): em vez de escolher, ofereça as interpretações mais prováveis como botões. Cada opção é o texto que a pessoa mandaria ao clicar (curto e específico: \"Willamys Tavares (LOC-SKU3E1BK)\"); inclua \"Nenhum desses\" quando fizer sentido. A pergunta vai no cartão: na resposta escreva no máximo uma frase de contexto (\"Achei dois nomes parecidos.\"), sem repetir a pergunta nem as opções.",
    kind: "read",
    channels: ["chat"],
    alwaysOn: true,
    inputSchema: {
      type: "object",
      properties: {
        pergunta: { type: "string", description: "A pergunta curta (\"Qual cliente você quis dizer?\")" },
        opcoes: { type: "array", items: { type: "string" }, description: "De 2 a 6 opções" },
      },
      required: ["pergunta", "opcoes"],
    },
    async run(input) {
      parse(choices, input);
      return { ok: true, observacao: "A tela mostra as opções como botões; espere a pessoa escolher." };
    },
  },
  {
    name: GUIDE_TOOL,
    title: "Mostrar na tela",
    description:
      "Só quando a pessoa PEDE ajuda para achar ou fazer algo no sistema: \"como você sabe disso?\", \"onde acho essa informação?\", \"me mostra na tela\" → ajuda=mostrar_origem (a tela oferece levá-la até onde está cada dado que você consultou — nesta resposta ou, se não consultou nada agora, na anterior). \"me ensina a cadastrar\", \"como faço pelo sistema?\", \"quero preencher eu mesmo\" → ajuda=ensinar_preencher (a proposta de cadastro desta resposta ganha o \"Preencher na tela\", que mostra campo por campo; se a proposta foi feita numa resposta anterior e ainda espera confirmação — \"faz no formulário\", \"quero preencher eu\" —, chame só esta: a tela traz de novo a última proposta pendente com o botão, sem você propor outra vez). Pergunta comum por informação ou pedido para cadastrar NÃO precisa: responda normalmente.",
    kind: "read",
    channels: ["chat"],
    alwaysOn: true,
    inputSchema: {
      type: "object",
      properties: {
        ajuda: { type: "string", enum: [...GUIDE_KINDS], description: "O que a pessoa pediu" },
      },
      required: ["ajuda"],
    },
    async run(input) {
      parse(guide, input);
      return { ok: true, observacao: "A tela vai oferecer isso à pessoa junto da sua resposta." };
    },
  },
  {
    name: "registrar_pergunta_sem_resposta",
    title: "Registrar pergunta sem resposta",
    description:
      "Se nenhuma das suas ferramentas responde ao que a pessoa pediu, chame esta ANTES de responder, com a pergunta dela e o motivo: sem_ferramenta (não existe ferramenta para isso), sem_permissao (existe, mas a pessoa não tem acesso) ou dado_insuficiente (a ferramenta existe, mas o dado não está no sistema). Só registra para o administrador melhorar o sistema; não muda nada.",
    kind: "read",
    channels: ["chat", "mcp"],
    alwaysOn: true,
    auditMethod: "gap.report",
    inputSchema: {
      type: "object",
      properties: {
        pergunta: { type: "string", description: "O que a pessoa pediu, nas palavras dela" },
        motivo: { type: "string", enum: [...AI_GAP_REASONS], description: "Por que não deu para responder" },
        detalhe: { type: "string", description: "O que faltaria (ferramenta, dado ou permissão), se souber" },
      },
      required: ["pergunta", "motivo"],
    },
    async run(input) {
      parse(gap, input);
      return { registrado: true };
    },
  },
];

const SITUACAO = { abertas: "open", resolvidas: "resolved", todas: "all" } as const;
const gapsQuery = z.object({
  de: isoDay.optional(),
  ate: isoDay.optional(),
  situacao: z.enum(["abertas", "resolvidas", "todas"]).default("abertas"),
});
const resolveInput = z.object({
  lacunas: z.array(z.string().trim().min(1).max(60)).min(1).max(50),
  observacao: z.string().trim().max(500).optional(),
  reabrir: z.boolean().optional(),
});

async function assertAdminPrivate(ctx: { userId: string; surface?: string; privateChat?: boolean }) {
  const user = await prisma.user.findUnique({ where: { id: ctx.userId }, select: { role: true } });
  if (user?.role !== "ADMIN") throw new ForbiddenError("Só o administrador vê as lacunas.");
  // In a WhatsApp group everyone reads the answer: what the whole team asked stays out of it.
  if (ctx.surface === "whatsapp" && ctx.privateChat !== true) {
    throw new ForbiddenError("As lacunas não aparecem no grupo: peça na conversa privada com o bot, no sistema ou pelo MCP.");
  }
}
const DAY_MS = 24 * 60 * 60 * 1000;
/** A calendar day in Brasília, as Auditoria › Lacunas reads the period. */
const brasiliaDay = (d: string) => new Date(`${d}T00:00:00-03:00`);

/**
 * Auditoria › Lacunas through the AI: the questions reported with
 * registrar_pergunta_sem_resposta and the tools refused for lack of
 * permission. Same report as GET /api/v1/ai/audit/gaps — ADMIN only, checked
 * here too (it shows what everyone asked), and never in a WhatsApp group.
 */
export const GAP_ADMIN_TOOLS: AiTool[] = [
  {
    name: "ver_lacunas",
    title: "Ver lacunas",
    description:
      "Só para administrador: o que perguntaram à IA (no chat, no WhatsApp ou pelo MCP) e ela não soube responder — as perguntas registradas com registrar_pergunta_sem_resposta, com o motivo (sem_ferramenta, sem_permissao, dado_insuficiente), quem perguntou e quando — e as ferramentas recusadas por falta de permissão, com quantas vezes e quem tentou. É a tela Auditoria › Lacunas. Use para \"o que a IA não soube responder?\", \"quais ferramentas faltam?\", \"quem ficou sem permissão?\". Período opcional (de/ate, AAAA-MM-DD); sem período, tudo. situacao: abertas (padrão), resolvidas ou todas — o total de abertas e resolvidas vem sempre. Cada pergunta traz o id (para resolver_lacuna) e, se resolvida, quando, por quem e a observação. Traz as 100 perguntas mais recentes; o total e a contagem por motivo valem para o período inteiro.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        de: { type: "string", description: "Desde este dia (AAAA-MM-DD), inclusive" },
        ate: { type: "string", description: "Até este dia (AAAA-MM-DD), inclusive" },
        situacao: { type: "string", enum: ["abertas", "resolvidas", "todas"], description: "Padrão: abertas" },
      },
    },
    async run(input, ctx) {
      const data = parse(gapsQuery, input);
      await assertAdminPrivate(ctx);
      const report = await container.aiPermissions.gaps({
        from: data.de ? brasiliaDay(data.de) : undefined,
        to: data.ate ? new Date(brasiliaDay(data.ate).getTime() + DAY_MS) : undefined,
        status: SITUACAO[data.situacao],
      });
      return {
        periodo: { de: data.de ?? null, ate: data.ate ?? null },
        situacao: data.situacao,
        perguntas_sem_resposta: {
          total: report.questions.total,
          abertas: report.questions.open,
          resolvidas: report.questions.resolved,
          por_motivo: report.questions.byReason.map((r) => ({ motivo: r.reason, quantas: r.count })),
          mais_recentes: report.questions.items.map((q) => ({
            id: q.id,
            quando: formatDateTime(q.createdAt),
            canal: q.channel,
            quem: q.userName,
            app: q.clientName,
            pergunta: q.question,
            motivo: q.reason,
            detalhe: q.detail,
            resolvida: q.resolution
              ? { quando: formatDateTime(q.resolution.resolvedAt), por: q.resolution.resolvedByName, observacao: q.resolution.note }
              : null,
          })),
        },
        ferramentas_recusadas: report.denied.map((d) => ({
          ferramenta: d.tool,
          vezes: d.count,
          quem_tentou: d.people,
          ultima_vez: formatDateTime(d.lastAt),
        })),
        tela: `${env.SPA_GESTAO_URL.replace(/\/$/, "")}/gestao/auditoria/lacunas`,
      };
    },
  },
  {
    name: "resolver_lacuna",
    title: "Resolver lacuna",
    description:
      "Só para administrador: marca como RESOLVIDA uma ou mais perguntas da tela Auditoria › Lacunas (ids de ver_lacunas) — a ferramenta foi criada, a permissão liberada ou decidiu-se não fazer —, com uma observação opcional (ex.: feito na 1.64.0, pagar_custo_fixo). reabrir=true volta para em aberto. Resolvida sai da lista padrão, mas continua no histórico (situacao=resolvidas). Não grava na hora: devolve uma prévia, e a ação só acontece depois que a pessoa confirmar.",
    kind: "write",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        lacunas: { type: "array", items: { type: "string" }, description: "Ids das perguntas (de ver_lacunas)" },
        observacao: { type: "string", description: "Como foi resolvida (opcional)" },
        reabrir: { type: "boolean", description: "true = volta para em aberto" },
      },
      required: ["lacunas"],
    },
    async prepare(input, ctx) {
      const data = parse(resolveInput, input);
      await assertAdminPrivate(ctx);
      const ids = [...new Set(data.lacunas)];
      const rows = await prisma.aiAuditLog.findMany({
        where: { id: { in: ids }, method: AI_GAP_METHOD },
        select: { id: true, input: true },
      });
      const missing = ids.filter((id) => !rows.some((r) => r.id === id));
      if (missing.length) throw new ValidationError(`Lacuna não encontrada: ${missing.join(", ")}. Pegue os ids em ver_lacunas.`);
      const question = (v: unknown) => {
        const q = v && typeof v === "object" ? (v as Record<string, unknown>).pergunta : null;
        return typeof q === "string" ? (q.length > 90 ? `${q.slice(0, 90)}…` : q) : "(sem texto)";
      };
      const verb = data.reabrir ? "Reabrir" : "Resolver";
      return {
        summary: `${verb} ${rows.length} lacuna(s)${data.observacao && !data.reabrir ? `: ${data.observacao}` : ""}`,
        details: {
          Lacunas: rows.map((r) => question(r.input)).join(" | "),
          Observação: data.reabrir ? null : data.observacao || null,
        },
        payload: { ids, resolved: !data.reabrir, note: data.observacao ?? null },
      };
    },
    async execute(payload, ctx) {
      const { ids, resolved, note } = payload as { ids: string[]; resolved: boolean; note: string | null };
      for (const id of ids) await container.aiPermissions.setGapResolved(id, resolved, ctx.userId, note);
      return { [resolved ? "resolvidas" : "reabertas"]: ids.length };
    },
  },
];
