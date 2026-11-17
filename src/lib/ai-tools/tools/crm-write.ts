import { z } from "zod";
import { STAFF_LEAD_ORIGINS, staffLeadOrigin } from "@/core/crm/channel-presets";
import {
  SDR_ACTIVITY_TYPES,
  isTerminalLeadStatus,
  type LeadActivityType,
  type LeadStatus,
} from "@/core/crm/lead.entity";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { LEAD_ACTIVITY_LABELS, LEAD_STATUS_LABELS } from "@/lib/labels";
import { type AiTool, label, parse } from "../shared";

/** Stages the AI may move a lead to: the open ones (won/lost stay human). */
const AI_LEAD_STAGES = ["NEW", "CONTACTED", "QUALIFYING", "DOCUMENTS", "CONTRACT"] as const;
const ACTIVITY_TYPES = SDR_ACTIVITY_TYPES as readonly string[];

const newLead = z.object({
  nome: z.string().trim().min(2, "informe o nome").max(120),
  telefone: z.string().trim().refine((v) => v.replace(/\D/g, "").length >= 10, "telefone com DDD"),
  email: z.string().trim().email().max(160).optional(),
  origem: z.string().refine((v) => !!staffLeadOrigin(v), "origem inválida"),
  veiculo_desejado: z.string().trim().max(120).optional(),
  observacao: z.string().trim().max(1000).optional(),
});
const activity = z.object({
  lead_id: z.string().trim().min(1).max(60),
  tipo: z.string().refine((v) => ACTIVITY_TYPES.includes(v), "tipo inválido"),
  nota: z.string().trim().max(2000).optional(),
});
const note = z.object({
  lead_id: z.string().trim().min(1).max(60),
  texto: z.string().trim().min(1, "escreva a observação").max(2000),
});
const stage = z.object({
  lead_id: z.string().trim().min(1).max(60),
  estagio: z.enum(AI_LEAD_STAGES),
});

async function findLead(id: string) {
  const lead = await container.crm.getLead(id).catch(() => null);
  if (!lead) throw new ValidationError("Lead não encontrado. Busque com buscar_leads.");
  return lead;
}

/** An open lead (won/lost don't change), or a clear refusal. */
async function openLead(id: string) {
  const lead = await findLead(id);
  if (isTerminalLeadStatus(lead.status)) {
    throw new ValidationError("Lead encerrado (ganho ou perdido) não muda mais: retome-o pela tela do CRM.");
  }
  return lead;
}

const CONFIRM_NOTE =
  "Não grava na hora: devolve uma prévia, e a ação só acontece depois que a pessoa confirmar.";

/**
 * Light writes on the CRM (chat + MCP): create a lead, log an activity, add an
 * observation, move an open stage. ALWAYS confirmed by the person (the runner
 * turns the call into a pending action). Nothing here touches money.
 */
export const CRM_WRITE_TOOLS: AiTool[] = [
  {
    name: "criar_lead",
    title: "Criar lead no CRM",
    description: `Cria um lead no CRM (interessado trazido pela equipe). Use quando a pessoa pedir para cadastrar um interessado; antes, confira com buscar_leads se ele já existe. Origens: ${STAFF_LEAD_ORIGINS.map((o) => `${o.key} (${o.label})`).join(", ")}. ${CONFIRM_NOTE}`,
    kind: "write",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        nome: { type: "string", description: "Nome do interessado" },
        telefone: { type: "string", description: "Telefone com DDD" },
        email: { type: "string", description: "E-mail (opcional)" },
        origem: { type: "string", enum: STAFF_LEAD_ORIGINS.map((o) => o.key), description: "Como chegou" },
        veiculo_desejado: { type: "string", description: "Veículo que ele quer (opcional)" },
        observacao: { type: "string", description: "Anotação inicial (opcional)" },
      },
      required: ["nome", "telefone", "origem"],
    },
    async prepare(input) {
      const data = parse(newLead, input);
      const origin = staffLeadOrigin(data.origem)?.label;
      return {
        summary: `Criar o lead ${data.nome} (${data.telefone}), origem ${origin}`,
        details: {
          Nome: data.nome,
          Telefone: data.telefone,
          "E-mail": data.email ?? null,
          Origem: origin,
          "Veículo desejado": data.veiculo_desejado ?? null,
          "Observação": data.observacao ?? null,
        },
        payload: data,
      };
    },
    async execute(payload, ctx) {
      const data = parse(newLead, payload);
      const lead = await container.crm.createStaffLead(
        {
          name: data.nome,
          phone: data.telefone,
          email: data.email ?? null,
          desiredVehicle: data.veiculo_desejado ?? null,
          origin: data.origem,
          note: data.observacao ?? null,
        },
        ctx.userId,
      );
      return { lead_id: lead.id, nome: lead.name, estagio: label(LEAD_STATUS_LABELS, lead.status) };
    },
  },
  {
    name: "registrar_atividade_lead",
    title: "Registrar atividade no lead",
    description: `Registra uma atividade na trilha de um lead (ligação, WhatsApp, reunião…). Use quando a pessoa contar um contato feito; ache o lead com buscar_leads. Tipos: ${ACTIVITY_TYPES.map((t) => `${t} (${LEAD_ACTIVITY_LABELS[t] ?? t})`).join(", ")}. ${CONFIRM_NOTE}`,
    kind: "write",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        lead_id: { type: "string", description: "Id do lead" },
        tipo: { type: "string", enum: [...ACTIVITY_TYPES], description: "Tipo da atividade" },
        nota: { type: "string", description: "O que aconteceu" },
      },
      required: ["lead_id", "tipo"],
    },
    async prepare(input) {
      const data = parse(activity, input);
      const lead = await findLead(data.lead_id);
      const kind = label(LEAD_ACTIVITY_LABELS, data.tipo);
      return {
        summary: `Registrar "${kind}" no lead ${lead.name}`,
        details: { Lead: lead.name, Tipo: kind, Nota: data.nota ?? null },
        payload: data,
      };
    },
    async execute(payload, ctx) {
      const data = parse(activity, payload);
      const a = await container.crm.addActivity(data.lead_id, data.tipo as LeadActivityType, data.nota ?? "", ctx.userId);
      return { atividade_id: a.id, tipo: label(LEAD_ACTIVITY_LABELS, a.type), em: a.createdAt };
    },
  },
  {
    name: "anotar_no_lead",
    title: "Anotar observação no lead",
    description: `Acrescenta uma linha às observações de um lead (o texto que já existe fica). Use para guardar um dado combinado ("prefere pagar aos sábados"); para contar um contato, use registrar_atividade_lead. ${CONFIRM_NOTE}`,
    kind: "write",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        lead_id: { type: "string", description: "Id do lead" },
        texto: { type: "string", description: "A observação a acrescentar" },
      },
      required: ["lead_id", "texto"],
    },
    async prepare(input) {
      const data = parse(note, input);
      const lead = await findLead(data.lead_id);
      return {
        summary: `Acrescentar uma observação no lead ${lead.name}`,
        details: { Lead: lead.name, "Observação nova": data.texto },
        payload: data,
      };
    },
    async execute(payload) {
      const data = parse(note, payload);
      // Read again at confirmation: whatever was typed in between stays.
      const lead = await findLead(data.lead_id);
      const notes = lead.notes?.trim() ? `${lead.notes.trim()}\n${data.texto}` : data.texto;
      await container.crm.updateNotes(lead.id, notes);
      return { lead_id: lead.id, observacoes: notes };
    },
  },
  {
    name: "mover_estagio_lead",
    title: "Mudar o estágio do lead",
    description: `Move um lead aberto para outro estágio do funil: ${AI_LEAD_STAGES.map((s) => `${s} (${LEAD_STATUS_LABELS[s]})`).join(", ")}. Efetivar ou perder o lead fica na tela do CRM. ${CONFIRM_NOTE}`,
    kind: "write",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        lead_id: { type: "string", description: "Id do lead" },
        estagio: { type: "string", enum: [...AI_LEAD_STAGES], description: "Estágio novo" },
      },
      required: ["lead_id", "estagio"],
    },
    async prepare(input) {
      const data = parse(stage, input);
      const lead = await openLead(data.lead_id);
      if (lead.status === data.estagio) throw new ValidationError("O lead já está nesse estágio.");
      return {
        summary: `Mover o lead ${lead.name} de ${label(LEAD_STATUS_LABELS, lead.status)} para ${label(LEAD_STATUS_LABELS, data.estagio)}`,
        details: {
          Lead: lead.name,
          De: label(LEAD_STATUS_LABELS, lead.status),
          Para: label(LEAD_STATUS_LABELS, data.estagio),
        },
        payload: data,
      };
    },
    async execute(payload, ctx) {
      const data = parse(stage, payload);
      await openLead(data.lead_id);
      const lead = await container.crm.moveStatus(data.lead_id, data.estagio as LeadStatus, ctx.userId);
      return { lead_id: lead.id, estagio: label(LEAD_STATUS_LABELS, lead.status) };
    },
  },
];
