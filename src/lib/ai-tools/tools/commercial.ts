import { z } from "zod";
import { leadSource } from "@/app/api/v1/crm/lead-dto";
import { loadProjectionSeed, projectionStateSchema } from "@/app/api/v1/projections/projection-seed";
import { LEAD_STATUSES, lostReasonLabel } from "@/core/crm/lead.entity";
import {
  decodeProjectionState,
  encodeProjectionState,
  projectOperation,
  type ProjectionLine,
} from "@/core/projections/projection";
import { PROPOSAL_STATUSES, proposalRecipientName, type Proposal } from "@/core/proposals/proposal.entity";
import { SIGNATURE_REQUEST_STATUSES, signatureBlockers } from "@/core/signatures/signature-request.entity";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { matchesSearch } from "@/core/shared/search";
import {
  DOCUMENT_OWNER_LABELS,
  LEAD_ACTIVITY_LABELS,
  LEAD_STATUS_LABELS,
  PAYMENT_PURPOSE_LABELS,
  PROPOSAL_STATUS_LABELS,
  SIGNATURE_REQUEST_STATUS_LABELS,
  SIGNATURE_SIGNER_STATUS_LABELS,
  SIGNER_ROLE_LABELS,
  VEHICLE_STATUS_LABELS,
} from "@/lib/labels";
import { type AiTool, LIST_LIMIT, byIdOrCode, day, isoDay, label, money, parse } from "../shared";

const OWNER_LABELS = DOCUMENT_OWNER_LABELS as Record<string, string>;
const sourceName = (source: string) => (source === "direto" ? "Direto" : source);
const when = (d: Date | null | undefined) => (d ? d.toISOString() : null);
/** Inside [de, ate] by calendar day (inclusive); open ends pass. */
const inPeriod = (d: Date, de?: string, ate?: string) => {
  const k = day(d)!;
  return (!de || k >= de) && (!ate || k <= ate);
};

/** Clicksign webhook events, in Portuguese (unknown names pass as they are). */
const CLICKSIGN_EVENT_LABELS: Record<string, string> = {
  upload: "Documento enviado ao Clicksign",
  add_signer: "Signatário adicionado",
  remove_signer: "Signatário removido",
  sign: "Assinatura de um signatário",
  refusal: "Recusa de um signatário",
  close: "Envelope finalizado",
  auto_close: "Envelope finalizado automaticamente",
  document_closed: "Documento assinado por todos",
  cancel: "Envelope cancelado",
  deadline: "Prazo vencido",
  update_deadline: "Prazo alterado",
  update_auto_close: "Fechamento automático alterado",
};
const WEBHOOK_STATUS_LABELS: Record<string, string> = {
  RECEIVED: "Recebido",
  PROCESSED: "Processado",
  FAILED: "Falhou",
  IGNORED: "Ignorado",
};

const period = {
  de: isoDay.optional(),
  ate: isoDay.optional(),
};
const periodProps = {
  de: { type: "string", description: "Criado a partir de (AAAA-MM-DD)" },
  ate: { type: "string", description: "Criado até (AAAA-MM-DD)" },
} as const;

const searchLeads = z.object({
  busca: z.string().trim().max(80).optional(),
  estagio: z.enum(LEAD_STATUSES).optional(),
  origem: z.string().trim().max(80).optional(),
  ...period,
});
const searchProposals = z.object({
  busca: z.string().trim().max(80).optional(),
  situacao: z.enum(PROPOSAL_STATUSES).optional(),
  ...period,
});
const searchSignatures = z.object({
  busca: z.string().trim().max(80).optional(),
  situacao: z.enum(SIGNATURE_REQUEST_STATUSES).optional(),
  ...period,
});

const nonNegative = z.number().finite().min(0);
const projectionInput = z.object({
  sim: z.string().trim().max(20_000).optional(),
  meses: z.number().int().min(1).max(120).optional(),
  aluguel_semanal: nonNegative.optional(),
  manutencao_mensal: nonNegative.optional(),
  custo_fixo_mensal: nonNegative.optional(),
  aplicar_a_todos: z.boolean().optional(),
  todos_alugados: z.boolean().optional(),
  veiculos_extras: z
    .array(
      z.object({
        descricao: z.string().trim().min(1).max(120),
        quantidade: z.number().int().min(1).max(1000),
        aluguel_semanal: nonNegative.optional(),
        manutencao_mensal: nonNegative.optional(),
        fornecedores_mensal: nonNegative.optional(),
        parcela_mensal: nonNegative.optional(),
      }),
    )
    .max(10)
    .optional(),
});

/** A proposal's frozen HTML as a short plain-text excerpt (never the whole thing). */
function textExcerpt(html: string, max = 400): string {
  const text = html
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > max ? `${text.slice(0, max).trimEnd()}…` : text;
}

/** The terms typed when the proposal was issued, as the server formatted them (`proposal.*`). */
function proposalTerms(p: Proposal) {
  const terms = (p.variables?.proposal ?? {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  return {
    valor: text(terms.rate),
    periodicidade: text(terms.ratePeriod),
    caucao: text(terms.cautionTotal),
    inicio_previsto: text(terms.startDate),
    observacoes: text(terms.notes),
  };
}

/** Leads and vehicles of a batch of proposals, looked up once. */
async function proposalRefs(proposals: Proposal[]) {
  const ids = (pick: (p: Proposal) => string | null) => [
    ...new Set(proposals.map(pick).filter((id): id is string => !!id)),
  ];
  const [leads, vehicles] = await Promise.all([
    container.crm.leadsByIds(ids((p) => p.leadId)),
    container.vehicles.byIds(ids((p) => p.vehicleId)),
  ]);
  return { leads: new Map(leads.map((l) => [l.id, l])), vehicles: new Map(vehicles.map((v) => [v.id, v])) };
}

function proposalItem(p: Proposal, refs: Awaited<ReturnType<typeof proposalRefs>>) {
  const lead = p.leadId ? refs.leads.get(p.leadId) : undefined;
  const vehicle = p.vehicleId ? refs.vehicles.get(p.vehicleId) : undefined;
  return {
    id: p.id,
    situacao: label(PROPOSAL_STATUS_LABELS, p.status),
    destinatario: { nome: proposalRecipientName(p), telefone: p.recipientPhone, email: p.recipientEmail },
    lead: lead ? { id: lead.id, nome: lead.name, estagio: label(LEAD_STATUS_LABELS, lead.status) } : null,
    avulsa: !p.leadId,
    veiculo: vehicle ? `${vehicle.brand.name} ${vehicle.model.name} ${vehicle.year} · ${vehicle.plate}` : null,
    ...proposalTerms(p),
    motivo_da_recusa: p.rejectionReason,
    criada_em: day(p.createdAt),
    atualizada_em: day(p.updatedAt),
  };
}

async function signatureDocument(documentId: string) {
  const doc = await container.documents.findById(documentId);
  return doc ? { arquivo: doc.filename, de: label(OWNER_LABELS, doc.ownerType), dono_id: doc.ownerId } : null;
}

const projectionLine = (l: ProjectionLine) => ({
  veiculo: l.label,
  placa: l.plate || null,
  quantidade: l.qty,
  alugado: l.active,
  aluguel_semanal: money(l.rent),
  manutencao_mensal: money(l.maint),
  fornecedores_mensal: money(l.suppliers),
  parcela_mensal: money(l.finance),
  meses_de_parcela: l.financeMonths,
  faturamento: money(l.revenue),
  custo: money(l.cost),
  resultado: money(l.result),
});

/**
 * Comercial, painel e projeções (chat + MCP), read only. Each entity has the
 * trio buscar → ver → histórico, and the descriptions say when to use each and
 * what to call next, so the model chains them on its own:
 * - lead: buscar_leads → ver_lead (registers.ts) → atividades_do_lead;
 * - proposta: buscar_propostas → ver_proposta → historico_da_proposta;
 * - assinatura: buscar_assinaturas → ver_assinatura → historico_da_assinatura.
 * Plus the funnel, the dashboard and the server's projection. Every total is
 * the server's; the model never adds money.
 */
export const COMMERCIAL_TOOLS: AiTool[] = [
  {
    name: "funil_crm",
    title: "Funil do CRM",
    description:
      "Use para perguntas de visão geral do comercial: \"como está o funil?\", \"quantos leads em qualificação?\", \"qual origem converte mais?\", \"por que estamos perdendo leads?\". Devolve, sem leads de teste, quantos leads há em cada estágio, por origem (leads, efetivados e conversão %) e os motivos de perda — números prontos do servidor, não some. Para ver QUEM está num estágio ou origem, chame em seguida buscar_leads com estagio/origem.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: { type: "object", properties: {} },
    async run() {
      const funnel = await container.crm.funnel();
      const byStatus = funnel.byStatus as Record<string, number>;
      return {
        por_estagio: Object.keys(LEAD_STATUS_LABELS).map((code) => ({
          codigo: code,
          estagio: label(LEAD_STATUS_LABELS, code),
          leads: byStatus[code] ?? 0,
        })),
        por_origem: [...funnel.bySource]
          .sort((a, b) => b.total - a.total)
          .slice(0, LIST_LIMIT)
          .map((s) => ({
            origem: sourceName(s.source),
            leads: s.total,
            efetivados: s.won,
            conversao_percentual: s.total > 0 ? Math.round((s.won / s.total) * 1000) / 10 : 0,
          })),
        motivos_de_perda: funnel.lostReasons
          .slice(0, LIST_LIMIT)
          .map((r) => ({ motivo: lostReasonLabel(r.code), leads: r.count })),
      };
    },
  },
  {
    name: "buscar_leads",
    title: "Buscar leads",
    description:
      "Use para achar leads do CRM (prospects) por nome, telefone ou e-mail, ou para listar quem está num estágio, veio de uma origem ou entrou num período (\"leads novos desta semana\", \"quem está em documentos?\"). Até 20, mais recentes primeiro; nunca os de teste; `total_encontrado` diz quantos há ao todo. Estágios: NEW, CONTACTED, QUALIFYING, DOCUMENTS, CONTRACT, WON, LOST. Em seguida: ver_lead {id} para o detalhe e atividades_do_lead {id} para o histórico de contatos.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        busca: { type: "string", description: "Nome, telefone ou e-mail" },
        estagio: { type: "string", enum: [...LEAD_STATUSES], description: "Código do estágio (ex.: QUALIFYING)" },
        origem: { type: "string", description: "Origem do primeiro contato (utm_source, ex.: instagram), ou \"direto\"" },
        ...periodProps,
      },
    },
    async run(input) {
      const { busca, estagio, origem, de, ate } = parse(searchLeads, input);
      const wanted = origem?.toLowerCase();
      const all = (await container.crm.listLeads()).filter(
        (l) =>
          !l.isTest &&
          (!estagio || l.status === estagio) &&
          (!wanted || leadSource(l).toLowerCase() === wanted) &&
          inPeriod(l.createdAt, de, ate) &&
          matchesSearch(busca, l.name, l.phone, l.email),
      );
      const rows = all.slice(0, LIST_LIMIT);
      const planIds = [...new Set(rows.map((l) => l.interestedPlanId).filter((id): id is string => !!id))];
      const plans = planIds.length
        ? await prisma.plan.findMany({ where: { id: { in: planIds } }, select: { id: true, name: true } })
        : [];
      const planName = new Map(plans.map((p) => [p.id, p.name]));
      return {
        total_encontrado: all.length,
        leads: rows.map((l) => ({
          id: l.id,
          nome: l.name,
          telefone: l.phone,
          estagio: label(LEAD_STATUS_LABELS, l.status),
          origem: sourceName(leadSource(l)),
          campanha: l.campaignLabel ?? l.first.utmCampaign ?? null,
          interesse: l.desiredModelName ?? l.desiredVehicle ?? null,
          plano_de_interesse: l.interestedPlanId ? (planName.get(l.interestedPlanId) ?? null) : null,
          criado_em: day(l.createdAt),
        })),
      };
    },
  },
  {
    name: "atividades_do_lead",
    title: "Atividades do lead",
    description:
      "Use para o histórico de um lead: \"quando falamos com ele pela última vez?\", \"o que já foi feito?\". Recebe o id (de buscar_leads). Devolve as atividades (até 20, mais recentes primeiro): tipo (ligação, WhatsApp, reunião, mudança de estágio, anotação…), nota, quem registrou e quando. Para propostas desse lead, use buscar_propostas com o nome dele.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", description: "Id do lead (de buscar_leads)" } },
      required: ["id"],
    },
    async run(input) {
      const { id } = parse(byIdOrCode, input);
      const lead = await container.crm.getLead(id);
      const activities = [...(await container.crm.listActivities(id))].sort(
        (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
      );
      return {
        lead: { id: lead.id, nome: lead.name, estagio: label(LEAD_STATUS_LABELS, lead.status) },
        total: activities.length,
        atividades: activities.slice(0, LIST_LIMIT).map((a) => ({
          tipo: label(LEAD_ACTIVITY_LABELS, a.type),
          nota: a.note,
          registrado_por: a.createdByName,
          quando: when(a.createdAt),
        })),
      };
    },
  },
  {
    name: "buscar_propostas",
    title: "Buscar propostas",
    description:
      "Use para achar propostas de locação (do funil e avulsas) pelo nome, telefone ou e-mail do destinatário, por situação ou por período de emissão (\"propostas em aberto\", \"o que mandamos este mês?\"). Situações: SENT (enviada, aguardando), ACCEPTED, REJECTED. Até 20, mais recentes primeiro, com destinatário, lead, veículo, valor e periodicidade como foram emitidos. Em seguida: ver_proposta {id} para o detalhe e historico_da_proposta {id} para a linha do tempo.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        busca: { type: "string", description: "Nome, telefone ou e-mail do destinatário" },
        situacao: { type: "string", enum: [...PROPOSAL_STATUSES], description: "Código da situação (ex.: SENT)" },
        ...periodProps,
      },
    },
    async run(input) {
      const { busca, situacao, de, ate } = parse(searchProposals, input);
      const all = (await container.proposals.listRecent(null)).filter(
        (p) =>
          (!situacao || p.status === situacao) &&
          inPeriod(p.createdAt, de, ate) &&
          matchesSearch(busca, proposalRecipientName(p), p.recipientPhone, p.recipientEmail),
      );
      const rows = all.slice(0, LIST_LIMIT);
      const refs = await proposalRefs(rows);
      return { total_encontrado: all.length, propostas: rows.map((p) => proposalItem(p, refs)) };
    },
  },
  {
    name: "ver_proposta",
    title: "Ver proposta",
    description:
      "Use quando já tem o id de uma proposta (de buscar_propostas) e precisa do detalhe: destinatário, lead, veículo, valor, periodicidade, caução, início previsto, observações, situação, modelo usado, cláusulas opcionais e um trecho curto do texto. Em seguida: historico_da_proposta {id} (o que aconteceu com ela) ou, se tiver lead, atividades_do_lead {lead.id}.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", description: "Id da proposta (de buscar_propostas)" } },
      required: ["id"],
    },
    async run(input) {
      const { id } = parse(byIdOrCode, input);
      const p = await container.proposals.getById(id);
      const [refs, template] = await Promise.all([
        proposalRefs([p]),
        p.templateId ? container.proposalTemplates.getById(p.templateId).catch(() => null) : null,
      ]);
      const clauseLabel = new Map(template?.clauses.map((c) => [c.key, c.label]));
      return {
        ...proposalItem(p, refs),
        modelo: template ? { nome: template.name, versao: p.templateVersion } : null,
        clausulas_opcionais: p.selectedClauses.map((key) => clauseLabel.get(key) ?? key),
        trecho_do_texto: textExcerpt(p.renderedHtml),
      };
    },
  },
  {
    name: "historico_da_proposta",
    title: "Histórico da proposta",
    description:
      "Use para \"o que aconteceu com essa proposta?\", \"quando foi aceita/recusada?\". Recebe o id (de buscar_propostas). Devolve a linha do tempo, mais antigo primeiro: emissão, aceite ou recusa (com o motivo) e as anotações que a proposta deixou no lead. Para o histórico completo do lead, chame atividades_do_lead {id do lead}.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", description: "Id da proposta (de buscar_propostas)" } },
      required: ["id"],
    },
    async run(input) {
      const { id } = parse(byIdOrCode, input);
      const p = await container.proposals.getById(id);
      const events: { quando: string | null; evento: string; detalhe: string | null; por: string | null }[] = [
        { quando: when(p.createdAt), evento: "Proposta emitida", detalhe: proposalRecipientName(p), por: null },
      ];
      // Accept/reject only bump `updatedAt` on the proposal; the lead's trail
      // has who and when (the routes write a NOTE "Proposta …").
      const leadNotes = p.leadId
        ? (await container.crm.listActivities(p.leadId)).filter(
            (a) => a.createdAt >= p.createdAt && /^proposta\b/i.test(a.note ?? ""),
          )
        : [];
      for (const a of leadNotes) {
        events.push({ quando: when(a.createdAt), evento: "Anotação no lead", detalhe: a.note, por: a.createdByName });
      }
      if (p.status !== "SENT" && !leadNotes.some((a) => /aceita|recusada/i.test(a.note ?? ""))) {
        events.push({
          quando: when(p.updatedAt),
          evento: p.status === "ACCEPTED" ? "Proposta aceita" : "Proposta recusada",
          detalhe: p.rejectionReason,
          por: null,
        });
      }
      events.sort((a, b) => (a.quando ?? "").localeCompare(b.quando ?? ""));
      return {
        id: p.id,
        destinatario: proposalRecipientName(p),
        situacao_atual: label(PROPOSAL_STATUS_LABELS, p.status),
        lead_id: p.leadId,
        eventos: events.slice(-LIST_LIMIT),
      };
    },
  },
  {
    name: "buscar_assinaturas",
    title: "Buscar assinaturas",
    description:
      "Use para achar pedidos de assinatura eletrônica (envelopes do Clicksign) pelo nome do pedido ou de um signatário, por situação ou por período (\"quais contratos estão esperando assinatura?\", \"o que foi assinado esta semana?\"). Situações: DRAFT (rascunho, não enviado), SENT (aguardando), SIGNED, REFUSED, CANCELED. Até 20, mais recentes primeiro, com quantos já assinaram. Em seguida: ver_assinatura {id} para cada signatário e historico_da_assinatura {id} para os eventos.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        busca: { type: "string", description: "Nome do pedido ou de um signatário" },
        situacao: { type: "string", enum: [...SIGNATURE_REQUEST_STATUSES], description: "Código da situação (ex.: SENT)" },
        ...periodProps,
      },
    },
    async run(input) {
      const { busca, situacao, de, ate } = parse(searchSignatures, input);
      const all = (await container.signatureRequests.list(situacao ? { status: [situacao] } : {})).filter(
        (r) =>
          (!situacao || r.status === situacao) &&
          inPeriod(r.createdAt, de, ate) &&
          matchesSearch(busca, r.name, ...r.signers.map((s) => s.name)),
      );
      const rows = all.slice(0, LIST_LIMIT);
      const docs = await container.documents.byIds([...new Set(rows.map((r) => r.documentId))]);
      const docById = new Map(docs.map((d) => [d.id, d]));
      return {
        total_encontrado: all.length,
        assinaturas: rows.map((r) => {
          const doc = docById.get(r.documentId);
          return {
            id: r.id,
            nome: r.name,
            situacao: label(SIGNATURE_REQUEST_STATUS_LABELS, r.status),
            signatarios: r.signers.length,
            ja_assinaram: r.signers.filter((s) => s.status === "SIGNED").length,
            documento: doc ? { arquivo: doc.filename, de: label(OWNER_LABELS, doc.ownerType), dono_id: doc.ownerId } : null,
            prazo: day(r.deadlineAt),
            enviado_em: day(r.sentAt),
            assinado_em: day(r.signedAt),
            criado_em: day(r.createdAt),
          };
        }),
      };
    },
  },
  {
    name: "ver_assinatura",
    title: "Ver assinatura",
    description:
      "Use quando já tem o id de um pedido de assinatura (de buscar_assinaturas) e precisa saber QUEM falta assinar: situação do envelope, prazo, o que ainda impede o envio (se rascunho) e cada signatário com papel, situação e quando assinou. Sem links nem dados de documento pessoal. Em seguida, para a linha do tempo (envio, cada assinatura, recusa, cancelamento): historico_da_assinatura {id}.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", description: "Id do pedido de assinatura (de buscar_assinaturas)" } },
      required: ["id"],
    },
    async run(input) {
      const { id } = parse(byIdOrCode, input);
      const r = await container.signatureRequests.getOrFail(id);
      return {
        id: r.id,
        nome: r.name,
        situacao: label(SIGNATURE_REQUEST_STATUS_LABELS, r.status),
        documento: await signatureDocument(r.documentId),
        mensagem: r.message,
        prazo: day(r.deadlineAt),
        lembrete_a_cada_dias: r.remindInterval,
        fecha_sozinho_quando_todos_assinam: r.autoClose,
        enviado_em: day(r.sentAt),
        assinado_em: day(r.signedAt),
        criado_em: day(r.createdAt),
        pendencias_para_enviar: r.status === "DRAFT" ? signatureBlockers(r) : [],
        signatarios: [...r.signers]
          .sort((a, b) => a.order - b.order)
          .map((s) => ({
            nome: s.name,
            ordem: s.order,
            papel: label(SIGNER_ROLE_LABELS, s.role),
            situacao: label(SIGNATURE_SIGNER_STATUS_LABELS, s.status),
            assinou_em: when(s.signedAt),
          })),
      };
    },
  },
  {
    name: "historico_da_assinatura",
    title: "Histórico da assinatura",
    description:
      "Use para \"o que aconteceu com esse envelope?\", \"quando fulano assinou?\", \"por que foi cancelado?\". Recebe o id (de buscar_assinaturas). Devolve a linha do tempo, mais antigo primeiro: criação, envio, cada assinatura de signatário, conclusão e os eventos recebidos do Clicksign (recusa, cancelamento, prazo vencido…), sem links nem tokens. Para a situação atual de cada signatário, use ver_assinatura {id}.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", description: "Id do pedido de assinatura (de buscar_assinaturas)" } },
      required: ["id"],
    },
    async run(input) {
      const { id } = parse(byIdOrCode, input);
      const r = await container.signatureRequests.getOrFail(id);
      const events: { quando: string | null; evento: string; detalhe: string | null }[] = [
        { quando: when(r.createdAt), evento: "Pedido criado", detalhe: r.name },
      ];
      if (r.sentAt) events.push({ quando: when(r.sentAt), evento: "Enviado para assinatura", detalhe: null });
      for (const s of r.signers) {
        if (s.signedAt) {
          events.push({ quando: when(s.signedAt), evento: "Signatário assinou", detalhe: `${s.name} (${label(SIGNER_ROLE_LABELS, s.role)})` });
        }
      }
      if (r.signedAt) events.push({ quando: when(r.signedAt), evento: "Documento assinado por todos", detalhe: null });

      // Provider events (only name/status/time — the payload never leaves).
      // The Clicksign eventId is "<event>:<documentKey>[:<signerKey>]".
      if (r.externalDocumentId) {
        const signerByKey = new Map(r.signers.filter((s) => s.externalId).map((s) => [s.externalId!, s.name]));
        const hooks = await prisma.webhookEvent.findMany({
          where: { provider: "clicksign", eventId: { contains: `:${r.externalDocumentId}` } },
          select: { eventId: true, eventType: true, status: true, receivedAt: true },
          orderBy: { receivedAt: "asc" },
          take: 50,
        });
        for (const h of hooks) {
          const signerKey = h.eventId.split(":")[2];
          const signer = signerKey ? signerByKey.get(signerKey) : undefined;
          events.push({
            quando: when(h.receivedAt),
            evento: `Clicksign: ${CLICKSIGN_EVENT_LABELS[h.eventType] ?? h.eventType}`,
            detalhe: [signer, h.status !== "PROCESSED" ? label(WEBHOOK_STATUS_LABELS, h.status) : null]
              .filter(Boolean)
              .join(" · ") || null,
          });
        }
      }
      events.sort((a, b) => (a.quando ?? "").localeCompare(b.quando ?? ""));
      return {
        id: r.id,
        nome: r.name,
        situacao_atual: label(SIGNATURE_REQUEST_STATUS_LABELS, r.status),
        eventos: events.slice(-LIST_LIMIT),
      };
    },
  },
  {
    name: "painel",
    title: "Números do painel",
    description:
      "Use para perguntas gerais sobre a operação (\"como estamos?\", \"quantos veículos alugados?\", \"quanto está em atraso?\", \"quanto gastamos de manutenção?\"). Devolve os números do painel da gestão, já calculados pelo servidor: frota por situação, locações ativas, custos fixos mensais, manutenções (total, 90 dias, por tipo, veículos que mais custaram), vistorias, inadimplência (em atraso, a vencer, por finalidade, clientes devendo), funil do CRM e aniversariantes do dia. Não traz saldo de contas. Não some valores: repasse. Para aprofundar: funil_crm, buscar_leads ou buscar_clientes/ver_cliente.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: { type: "object", properties: {} },
    async run() {
      // Same sources as GET /api/v1/dashboard (balances left out: sensitive).
      const count = async (filter: object) =>
        (await container.vehicles.list({ page: 1, pageSize: 1, ...filter })).total;
      const [a, delinquency, funnel, birthdays, rented, available] = await Promise.all([
        container.analytics.getDashboard(),
        container.billing.getDelinquencyStats(),
        container.crm.funnel(),
        container.birthdays.today(),
        count({ rented: true }),
        count({ status: "AVAILABLE", rented: false }),
      ]);
      const byStatus = funnel.byStatus as Record<string, number>;
      const m = a.maintenance;
      return {
        gerado_em: when(a.generatedAt),
        frota: {
          total: a.fleet.total,
          por_situacao: [
            { situacao: label(VEHICLE_STATUS_LABELS, "AVAILABLE"), veiculos: available },
            { situacao: label(VEHICLE_STATUS_LABELS, "RENTED"), veiculos: rented },
            { situacao: label(VEHICLE_STATUS_LABELS, "MAINTENANCE"), veiculos: a.fleet.maintenance },
            { situacao: label(VEHICLE_STATUS_LABELS, "INACTIVE"), veiculos: a.fleet.inactive },
          ],
        },
        locacoes_ativas: a.activeRentals,
        custos_fixos_da_empresa_mensal: money(a.companyMonthlySuppliers),
        parcelas_de_dividas_da_empresa_mensal: money(a.companyMonthlyDebts),
        manutencoes: {
          quantidade: m.count,
          quantidade_90_dias: m.count90d,
          custo_total: money(m.totalCost),
          custo_90_dias: money(m.cost90d),
          custo_medio: money(m.avgCost),
          sem_custo_informado: m.withoutCost,
          por_tipo: m.byType.map((t) => ({ tipo: t.label, quantidade: t.count, custo: money(t.cost ?? 0) })),
          por_servico: m.byService.slice(0, LIST_LIMIT).map((t) => ({ servico: t.label, quantidade: t.count })),
          veiculos_que_mais_custaram: m.costByVehicle
            .slice(0, 10)
            .map((v) => ({ veiculo: v.label, placa: v.plate, manutencoes: v.count, custo: money(v.cost) })),
        },
        vistorias: {
          quantidade: a.inspections.count,
          quantidade_90_dias: a.inspections.count90d,
          feitas_pelo_locatario: a.inspections.byLessee,
          feitas_pela_locadora: a.inspections.byLessor,
        },
        inadimplencia: {
          em_atraso: { cobrancas: delinquency.overdue.count, valor: money(delinquency.overdue.amount) },
          a_vencer: { cobrancas: delinquency.pending.count, valor: money(delinquency.pending.amount) },
          pagas: {
            quantidade: delinquency.paid.count,
            pagas_com_atraso: delinquency.paid.lateCount,
            media_dias_de_atraso: delinquency.paid.avgDaysLate,
          },
          em_atraso_por_finalidade: delinquency.overdueByPurpose.map((p) => ({
            finalidade: label(PAYMENT_PURPOSE_LABELS, p.purpose),
            cobrancas: p.count,
            valor: money(p.amount),
          })),
          clientes_em_atraso: delinquency.delinquentCustomers
            .slice(0, 10)
            .map((c) => ({ cliente_id: c.customerId, nome: c.name, cobrancas: c.count, valor: money(c.amount) })),
        },
        funil: {
          por_estagio: Object.keys(LEAD_STATUS_LABELS).map((code) => ({
            estagio: label(LEAD_STATUS_LABELS, code),
            leads: byStatus[code] ?? 0,
          })),
          por_origem: [...funnel.bySource]
            .sort((x, y) => y.total - x.total)
            .slice(0, 10)
            .map((s) => ({ origem: sourceName(s.source), leads: s.total, efetivados: s.won })),
        },
        aniversariantes_de_hoje: birthdays.map((b) => ({
          nome: b.name,
          quem: b.kind === "CUSTOMER" ? "Cliente" : "Equipe",
          idade: b.age,
        })),
      };
    },
  },
  {
    name: "projecao",
    title: "Projeção da operação",
    description:
      "Use para simulações de resultado: \"quanto lucramos em 12 meses?\", \"e se o aluguel fosse R$ 500?\", \"e se comprarmos mais 5 veículos?\", \"e se a frota inteira estiver alugada?\". É a mesma conta da tela Projeções e do Relatório, feita pelo servidor: faturamento, manutenção, fornecedores, financiamento, custo fixo da empresa, custos, lucro e margem no horizonte, e o resultado por veículo. Parte da frota real; aceita `sim` (o link da tela) e ajustes: meses (1–120), aluguel semanal e manutenção mensal padrão, custo fixo mensal, `aplicar_a_todos` (usa o aluguel e a manutenção padrão em todos os veículos, como o botão da tela), `todos_alugados` e veículos hipotéticos. Não some nem recalcule: repasse os números. Para comparar cenários, chame de novo com outros parâmetros.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        sim: { type: "string", description: "O parâmetro ?sim= copiado da tela Projeções (opcional)" },
        meses: { type: "integer", minimum: 1, maximum: 120, description: "Horizonte em meses (padrão 12)" },
        aluguel_semanal: { type: "number", description: "Aluguel semanal padrão, em reais" },
        manutencao_mensal: { type: "number", description: "Manutenção mensal padrão por veículo, em reais" },
        custo_fixo_mensal: { type: "number", description: "Custo fixo mensal da empresa, em reais" },
        aplicar_a_todos: { type: "boolean", description: "Aplica o aluguel e a manutenção padrão a todos os veículos" },
        todos_alugados: { type: "boolean", description: "Considera todos os veículos da frota alugados" },
        veiculos_extras: {
          type: "array",
          maxItems: 10,
          description: "Veículos hipotéticos a somar à frota",
          items: {
            type: "object",
            properties: {
              descricao: { type: "string" },
              quantidade: { type: "integer", minimum: 1 },
              aluguel_semanal: { type: "number", description: "Padrão: o aluguel semanal da base" },
              manutencao_mensal: { type: "number", description: "Padrão: a manutenção da base" },
              fornecedores_mensal: { type: "number" },
              parcela_mensal: { type: "number", description: "Parcela de financiamento por mês" },
            },
            required: ["descricao", "quantidade"],
          },
        },
      },
    },
    async run(input) {
      const opts = parse(projectionInput, input);
      const seed = await loadProjectionSeed();
      const decoded = decodeProjectionState(opts.sim, seed.vehicles, seed.defaults);
      const base = {
        ...decoded,
        ...(opts.meses != null ? { months: opts.meses } : {}),
        ...(opts.aluguel_semanal != null ? { rent: opts.aluguel_semanal } : {}),
        ...(opts.manutencao_mensal != null ? { maint: opts.manutencao_mensal } : {}),
        ...(opts.custo_fixo_mensal != null ? { company: opts.custo_fixo_mensal } : {}),
      };
      // Same validation as POST /projections/compute.
      const state = projectionStateSchema.parse({
        ...base,
        rows: base.rows.map((row) => ({
          ...row,
          ...(opts.aplicar_a_todos ? { rent: base.rent, maint: base.maint } : {}),
          ...(opts.todos_alugados ? { active: true } : {}),
        })),
        extras: [
          ...base.extras,
          ...(opts.veiculos_extras ?? []).map((x) => ({
            label: x.descricao,
            qty: x.quantidade,
            active: true,
            rent: x.aluguel_semanal ?? base.rent,
            maint: x.manutencao_mensal ?? base.maint,
            suppliers: x.fornecedores_mensal ?? 0,
            finance: x.parcela_mensal ?? 0,
            financeMonths: null,
          })),
        ],
      });
      const t = projectOperation(state, seed.vehicles);
      return {
        meses: t.months,
        base: {
          aluguel_semanal: money(state.rent),
          manutencao_mensal: money(state.maint),
          custo_fixo_mensal: money(state.company),
          parcelas_de_dividas_no_custo_fixo: money(seed.companyDebtsMonthly),
        },
        faturamento: money(t.revenue),
        manutencao: money(t.maintenance),
        fornecedores: money(t.suppliers),
        financiamento: money(t.financing),
        custo_fixo_da_empresa: money(t.company),
        custos: money(t.costs),
        lucro: money(t.profit),
        margem_percentual: Math.round(t.margin * 1000) / 10,
        veiculos_da_frota: t.real.length,
        por_veiculo: t.real.slice(0, LIST_LIMIT).map(projectionLine),
        veiculos_hipoteticos: t.extra.slice(0, LIST_LIMIT).map(projectionLine),
        pior_veiculo_em_manutencao: seed.worstVehicle
          ? {
              veiculo: seed.worstVehicle.label,
              placa: seed.worstVehicle.plate,
              custo_total: money(seed.worstVehicle.totalCost),
              meses: seed.worstVehicle.months,
            }
          : null,
        sim: encodeProjectionState(state),
      };
    },
  },
];
