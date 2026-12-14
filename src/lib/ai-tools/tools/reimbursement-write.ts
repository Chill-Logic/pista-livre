import { z } from "zod";
import { MAINTENANCE_SERVICES, MAINTENANCE_TYPES } from "@/core/maintenances/maintenance.entity";
import {
  composeRejectionNote,
  isPayable,
  isRejectable,
  REIMBURSEMENT_MISSING_ITEMS,
} from "@/core/reimbursements/reimbursement.entity";
import { todayCalendarInBrasilia } from "@/core/shared/date";
import { ValidationError } from "@/core/shared/errors";
import { env } from "@/infra/config/env";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { MAINTENANCE_SERVICE_LABELS, MAINTENANCE_TYPE_LABELS } from "@/lib/labels";
import {
  type ApproveLink,
  approveReimbursement,
  checkApproval,
  maintenanceCandidates,
} from "@/lib/reimbursements/approve";
import { type AiTool, TOOL_FILES_KEY, day, isoDay, label, parse } from "../shared";
import { checkFiles, fileList, fileUnder } from "./maintenance-write";

const gestao = (path: string) => `${env.SPA_GESTAO_URL.replace(/\/$/, "")}/gestao/${path}`;
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const CONFIRM_NOTE =
  "Não grava na hora: devolve uma prévia, e a ação só acontece depois que a pessoa confirmar.";
const NO_MONEY =
  "Nada aqui move dinheiro: o pix ao cliente é feito por fora (Asaas/banco).";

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
  .transform((v) =>
    (MAINTENANCE_TYPES as readonly string[]).includes(v.toUpperCase()) ? v.toUpperCase() : (TYPE_BY_WORD[v.toLowerCase()] ?? v),
  )
  .pipe(z.enum(MAINTENANCE_TYPES, { errorMap: () => ({ message: "use Preventiva, Corretiva, Revisão ou Outra" }) }));

const idSchema = z.object({ reembolso_id: z.string().trim().min(1).max(60) });

/** Document categories (slugs from seed-config) of a refund request's files. */
const REIMBURSEMENT_FILE_KINDS = ["recibo", "nota-fiscal", "comprovante", "orcamento", "foto", "outro"] as const;
const FILE_KIND_LABELS: Record<string, string> = {
  recibo: "Recibo",
  "nota-fiscal": "Nota fiscal",
  comprovante: "Comprovante",
  orcamento: "Orçamento",
  foto: "Foto",
  outro: "Outro",
};
const attachSchema = z.object({
  reembolso_id: z.string().trim().min(1).max(60),
  anexos: fileList(REIMBURSEMENT_FILE_KINDS),
});
const STATUS_LABELS = {
  PENDING: "Aguardando análise",
  APPROVED: "Aprovado",
  PAID: "Pago",
  REJECTED: "Recusado",
  FAILED: "Falhou",
};

const approveSchema = z.object({
  reembolso_id: z.string().trim().min(1).max(60),
  pedido_id: z.string().trim().min(1).max(60).optional(),
  manutencao_id: z.string().trim().min(1).max(60).optional(),
  nova_manutencao: z
    .object({
      veiculo: z.string().trim().max(60).optional(),
      data: isoDay,
      tipo: maintenanceType,
      servicos: z.array(z.enum(MAINTENANCE_SERVICES)).min(1, "informe ao menos um serviço").max(9),
      especificacoes: z.record(z.string().trim().max(120)).optional(),
      km: z.number().int().min(0).max(2_000_000).optional(),
      custo: z.number().min(0).max(1_000_000).optional(),
      oficina: z.string().trim().max(160).optional(),
      descricao: z.string().trim().max(2000).optional(),
    })
    .optional(),
  nao_e_manutencao: z.string().trim().min(3, "diga por que não é manutenção").max(500).optional(),
});

const paidSchema = z.object({
  reembolso_id: z.string().trim().min(1).max(60),
  data: isoDay,
  valor: z.number().positive().max(1_000_000).optional(),
  observacao: z.string().trim().max(500).optional(),
  avisar_no_whatsapp: z.boolean().optional(),
});

const MISSING_CODES = REIMBURSEMENT_MISSING_ITEMS.map((i) => i.code) as [string, ...string[]];
const rejectSchema = z.object({
  reembolso_id: z.string().trim().min(1).max(60),
  faltou: z.array(z.enum(MISSING_CODES)).max(MISSING_CODES.length).optional(),
  motivo: z.string().trim().max(500).optional(),
});

async function mustFind(id: string) {
  const r = await container.reimbursements.getById(id);
  if (!r) throw new ValidationError("Pedido de reembolso não encontrado. Busque com buscar_reembolsos.");
  return r;
}

/** Resolves a plate or id to the vehicle (only used when the request has no rental). */
async function vehicleIdOf(value: string | undefined): Promise<string | undefined> {
  if (!value) return undefined;
  const plate = value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const v = await prisma.vehicle.findFirst({ where: { OR: [{ id: value }, { plate }] }, select: { id: true } });
  if (!v) throw new ValidationError("Veículo não encontrado. Busque com buscar_veiculos.");
  return v.id;
}

const servicesText = (codes: string[], spec: Record<string, string> = {}) =>
  codes.map((s) => `${MAINTENANCE_SERVICE_LABELS[s] ?? s}${spec[s] ? ` (${spec[s]})` : ""}`).join(", ");

/**
 * Refund requests, worked end to end by the assistant (chat, WhatsApp, MCP):
 * see the files the customer sent, approve tied to a maintenance (an existing
 * one, a new one born from the request, or "não é manutenção"), record the pix
 * paid by hand, or reject with what was missing.
 */
export const REIMBURSEMENT_TOOLS: AiTool[] = [
  {
    name: "anexos_do_reembolso",
    title: "Ver anexos do reembolso",
    description:
      "Use para OLHAR os arquivos que o cliente mandou com um pedido de reembolso (recibo, nota, comprovante, foto do hodômetro/painel, foto da peça) — e, se o pedido já tem manutenção vinculada, os dela. Os arquivos chegam junto com a resposta e você os VÊ: leia valor, data, serviço, peça, oficina e km de lá. Nunca peça para a pessoa reenviar o que já está no pedido. Use antes de aprovar_reembolso para preencher a manutenção nova com o que está nos recibos.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: { reembolso_id: { type: "string", description: "Id do pedido (de buscar_reembolsos)" } },
      required: ["reembolso_id"],
    },
    async run(input) {
      const { reembolso_id } = parse(idSchema, input);
      const r = await mustFind(reembolso_id);
      const [own, fromMaintenance] = await Promise.all([
        container.documents.listByOwner("REIMBURSEMENT", r.id),
        r.maintenanceId ? container.documents.listByOwner("MAINTENANCE", r.maintenanceId) : [],
      ]);
      const all = [...own, ...fromMaintenance];
      return {
        reembolso_id: r.id,
        valor_pedido: r.amount,
        motivo: r.reason,
        anexos: all.map((d) => ({
          anexo_id: d.id,
          nome: d.filename,
          tipo: d.category?.name ?? null,
          de: d.ownerType === "REIMBURSEMENT" ? "pedido" : "manutenção vinculada",
        })),
        observacao: all.length ? null : "O pedido não tem anexos.",
        [TOOL_FILES_KEY]: all.map((d) => d.id),
      };
    },
  },
  {
    name: "anexar_ao_reembolso",
    title: "Anexar ao reembolso",
    description: `Guarda arquivos NO PEDIDO de reembolso do cliente, pela equipe: o recibo, a nota, o comprovante ou a foto que o cliente mandou por fora (WhatsApp, e-mail) e não pôs no pedido. reembolso_id (de buscar_reembolsos, ou o do aviso na conversa) + anexos (anexo_id + tipo: ${REIMBURSEMENT_FILE_KINDS.join(", ")}) — o anexo_id é o do arquivo que a pessoa mandou na conversa (ou a foto da mensagem marcada), ou o de listar_anexos_enviados/link_para_enviar_arquivo. Vale em qualquer situação do pedido (o comprovante costuma chegar depois). Use em vez de mandar recusar o pedido só porque faltou o anexo, quando a equipe já tem o arquivo. Depois de guardado, anexos_do_reembolso mostra o arquivo e aprovar_reembolso com manutenção nova o copia para ela. O cliente vê o anexo no portal. ${CONFIRM_NOTE}`,
    kind: "write",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        reembolso_id: { type: "string", description: "Id do pedido (de buscar_reembolsos)" },
        anexos: {
          type: "array",
          items: {
            type: "object",
            properties: { anexo_id: { type: "string" }, tipo: { type: "string", enum: [...REIMBURSEMENT_FILE_KINDS] } },
            required: ["anexo_id", "tipo"],
          },
        },
      },
      required: ["reembolso_id", "anexos"],
    },
    async prepare(input) {
      const data = parse(attachSchema, input);
      const r = await mustFind(data.reembolso_id);
      const files = await checkFiles(data.anexos);
      if (!files.length) {
        throw new ValidationError(
          "Diga qual arquivo anexar: o anexo_id do que a pessoa mandou na conversa (ou de listar_anexos_enviados).",
        );
      }
      const existing = await container.documents.listByOwner("REIMBURSEMENT", r.id);
      return {
        summary: `Anexar ${files.length} arquivo(s) ao reembolso de ${r.customerName ?? "cliente"} (${brl(r.amount)})`,
        details: {
          Pedido: `${r.customerName ?? "Cliente"} · ${brl(r.amount)}${r.rentalCode ? ` · ${r.rentalCode}` : ""}`,
          Situação: label(STATUS_LABELS, r.status),
          Motivo: r.reason,
          Anexar: files.map((f) => `${FILE_KIND_LABELS[f.kind] ?? f.kind} (${f.filename})`).join(", "),
          "Já no pedido": existing.length ? `${existing.length} anexo(s)` : "nenhum anexo",
        },
        payload: { id: r.id, files },
      };
    },
    async execute(payload) {
      const p = payload as { id: string; files: { id: string; kind: string }[] };
      const r = await mustFind(p.id);
      const filed = await fileUnder("REIMBURSEMENT", r.id, p.files);
      const total = (await container.documents.listByOwner("REIMBURSEMENT", r.id)).length;
      return {
        reembolso_id: r.id,
        anexos_guardados: filed,
        anexos_no_pedido: total,
        situacao: label(STATUS_LABELS, r.status),
        ...(r.maintenanceId
          ? { observacao: "O pedido já tem manutenção vinculada: o arquivo ficou no PEDIDO (aparece junto no card do reembolso), não na manutenção." }
          : {}),
        link: gestao(`reembolsos?pedido=${r.id}`),
      };
    },
  },
  {
    name: "aprovar_reembolso",
    title: "Aprovar reembolso",
    description: `Aprova um pedido de reembolso que está Aguardando análise, SEMPRE ligado a uma manutenção — escolha UM: manutencao_id (uma que já existe no veículo; ver_reembolso lista as candidatas), nova_manutencao (cria a manutenção a partir do pedido: data, tipo Preventiva/Corretiva/Revisão/Outra, serviços ${MAINTENANCE_SERVICES.join(", ")}, especificações, km, custo — padrão o valor pedido —, oficina e descrição; o veículo e a locação vêm do pedido; os anexos do pedido são copiados para ela) ou nao_e_manutencao (o motivo, quando o reembolso não é de serviço no veículo). Se a locação tem pedido de manutenção em aberto que o cliente pagou (buscar_pedidos_manutencao), passe pedido_id: ele fecha junto. Preencha a manutenção nova com o que está nos anexos (chame anexos_do_reembolso para vê-los: o km pode estar na foto do painel); não invente. Depois de aprovado, o pix é feito por fora e se registra com marcar_reembolso_pago. ${NO_MONEY} ${CONFIRM_NOTE}`,
    kind: "write",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        reembolso_id: { type: "string" },
        manutencao_id: { type: "string", description: "Manutenção já registrada que este reembolso pagou" },
        nova_manutencao: {
          type: "object",
          description: "Criar a manutenção a partir do pedido",
          properties: {
            veiculo: { type: "string", description: "Placa ou id — só se o pedido não tem locação" },
            data: { type: "string", description: "AAAA-MM-DD (do recibo)" },
            tipo: { type: "string", enum: ["Preventiva", "Corretiva", "Revisão", "Outra"] },
            servicos: { type: "array", items: { type: "string", enum: [...MAINTENANCE_SERVICES] } },
            especificacoes: { type: "object", description: "Por código de serviço: {\"FLUIDS\": \"Óleo 10W30\"}", additionalProperties: { type: "string" } },
            km: { type: "integer", description: "Do painel/hodômetro, se houver foto" },
            custo: { type: "number", description: "Em reais (padrão: o valor pedido)" },
            oficina: { type: "string" },
            descricao: { type: "string" },
          },
          required: ["data", "tipo", "servicos"],
        },
        nao_e_manutencao: { type: "string", description: "Por que este reembolso não é manutenção" },
        pedido_id: {
          type: "string",
          description: "Pedido de manutenção em aberto que o cliente pagou (buscar_pedidos_manutencao da locação): fecha junto com a aprovação",
        },
      },
      required: ["reembolso_id"],
    },
    async prepare(input) {
      const data = parse(approveSchema, input);
      const chosen = [data.manutencao_id, data.nova_manutencao, data.nao_e_manutencao].filter((v) => v !== undefined);
      if (chosen.length !== 1) {
        throw new ValidationError("Escolha UM: manutencao_id, nova_manutencao ou nao_e_manutencao.");
      }
      let link: ApproveLink;
      if (data.manutencao_id) link = { mode: "EXISTING", maintenanceId: data.manutencao_id };
      else if (data.nao_e_manutencao) link = { mode: "NONE", reason: data.nao_e_manutencao };
      else {
        const m = data.nova_manutencao!;
        const details = Object.fromEntries(
          Object.entries(m.especificacoes ?? {}).filter(([code, v]) => m.servicos.includes(code as never) && v),
        );
        link = {
          mode: "NEW",
          maintenance: {
            vehicleId: await vehicleIdOf(m.veiculo),
            type: m.tipo,
            performedAt: m.data,
            services: m.servicos,
            serviceDetails: Object.keys(details).length ? details : null,
            mileage: m.km ?? null,
            cost: m.custo ?? null,
            provider: m.oficina ?? null,
            description: m.descricao ?? null,
          },
        };
      }
      const { request, vehicle } = await checkApproval(data.reembolso_id, link, data.pedido_id);
      const pedidoId = data.pedido_id ?? null;
      const pedido = pedidoId ? await container.maintenanceRequests.getById(pedidoId) : null;
      const files = await container.documents.listByOwner("REIMBURSEMENT", request.id);
      const head = `${request.customerName ?? "Cliente"} · ${brl(request.amount)}${request.rentalCode ? ` · ${request.rentalCode}` : ""}${vehicle ? ` · ${vehicle.plate}` : ""}`;
      const base = {
        Pedido: head,
        Motivo: request.reason,
        "Resolve o pedido de manutenção": pedido ? `"${pedido.description}" de ${day(pedido.createdAt)}` : null,
      };

      if (link.mode === "EXISTING") {
        const m = await container.maintenances.getById(link.maintenanceId);
        const text = `${day(m.performedAt)} · ${servicesText(m.services)}${m.cost != null ? ` · ${brl(m.cost)}` : ""}`;
        return {
          summary: `Aprovar o reembolso de ${head}, ligado à manutenção de ${text}`,
          details: {
            ...base,
            Manutenção: text,
            "Atenção — valores diferentes":
              m.cost != null && Math.abs(m.cost - request.amount) >= 0.005
                ? `a manutenção custou ${brl(m.cost)} e o pedido é de ${brl(request.amount)}`
                : null,
            Depois: "pagar o pix por fora e registrar com marcar_reembolso_pago",
          },
          payload: { id: request.id, link, pedidoId },
        };
      }
      if (link.mode === "NONE") {
        return {
          summary: `Aprovar o reembolso de ${head} — não é manutenção: ${link.reason}`,
          details: { ...base, "Não é manutenção": link.reason, Depois: "pagar o pix por fora e registrar com marcar_reembolso_pago" },
          payload: { id: request.id, link, pedidoId },
        };
      }
      const m = link.maintenance;
      const cost = m.cost ?? request.amount;
      const { candidates } = await maintenanceCandidates(request);
      const twins = candidates.filter((c) => c.match);
      return {
        summary: `Aprovar o reembolso de ${head} e registrar a manutenção de ${m.performedAt}: ${servicesText(m.services, (m.serviceDetails ?? {}) as Record<string, string>)}, ${brl(cost)}${files.length ? `, com os ${files.length} anexo(s) do pedido` : ""}`,
        details: {
          ...base,
          "Manutenção nova": `${m.performedAt} · ${MAINTENANCE_TYPE_LABELS[m.type] ?? m.type} · ${servicesText(m.services, (m.serviceDetails ?? {}) as Record<string, string>)}`,
          Km: m.mileage ?? null,
          Custo: brl(cost),
          Oficina: m.provider || null,
          Descrição: m.description || request.reason,
          Anexos: files.length ? `${files.map((f) => f.filename).join(", ")} (copiados para a manutenção)` : null,
          "Atenção — parecidas já registradas (talvez seja uma delas)": twins.length
            ? twins.map((c) => `${day(c.performedAt)} · ${c.cost != null ? brl(c.cost) : "sem valor"} · ${servicesText(c.services)} (id ${c.id})`).join(" | ")
            : null,
        },
        payload: { id: request.id, link, pedidoId },
      };
    },
    async execute(payload, ctx) {
      const { id, link, pedidoId } = payload as { id: string; link: ApproveLink; pedidoId?: string | null };
      const { request, createdMaintenanceId, copiedFiles } = await approveReimbursement(id, ctx.userId, link, pedidoId);
      return {
        reembolso_id: request.id,
        situacao: "Aprovado · aguardando pagamento",
        manutencao_id: request.maintenanceId,
        manutencao_criada: Boolean(createdMaintenanceId),
        anexos_copiados: copiedFiles,
        nao_e_manutencao: request.notMaintenanceReason,
        proximo_passo: "Fazer o pix ao cliente por fora e registrar com marcar_reembolso_pago.",
        link: request.maintenanceId ? gestao(`manutencoes/${request.maintenanceId}`) : gestao("reembolsos"),
      };
    },
  },
  {
    name: "marcar_reembolso_pago",
    title: "Marcar reembolso como pago",
    description: `Registra que o reembolso JÁ APROVADO foi pago por fora: data AAAA-MM-DD do pix, valor pago (padrão: o valor pedido) e observação (ex.: de qual conta saiu). Pedido ainda em análise precisa ser aprovado antes (aprovar_reembolso, com a manutenção). ${NO_MONEY} ${CONFIRM_NOTE}`,
    kind: "write",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        reembolso_id: { type: "string" },
        data: { type: "string", description: "AAAA-MM-DD do pix enviado" },
        valor: { type: "number", description: "Em reais (padrão: o valor pedido)" },
        observacao: { type: "string" },
        avisar_no_whatsapp: { type: "boolean", description: "Avisa o cliente no WhatsApp (valor, data e os comprovantes já anexados). Padrão: sim" },
      },
      required: ["reembolso_id", "data"],
    },
    async prepare(input) {
      const data = parse(paidSchema, input);
      const r = await mustFind(data.reembolso_id);
      if (!isPayable(r)) {
        throw new ValidationError(
          r.status === "PENDING"
            ? "Este pedido ainda está em análise: aprove antes com aprovar_reembolso (com a manutenção)."
            : r.status === "PAID"
              ? "Este reembolso já está pago."
              : "Este reembolso não pode ser marcado como pago.",
        );
      }
      if (new Date(`${data.data}T00:00:00Z`) > todayCalendarInBrasilia()) {
        throw new ValidationError("A data do pagamento está no futuro.");
      }
      const value = data.valor ?? r.amount;
      return {
        summary: `Marcar como pago o reembolso de ${r.customerName ?? "cliente"}: ${brl(value)} em ${data.data}`,
        details: {
          Pedido: `${r.customerName ?? "Cliente"} · ${brl(r.amount)}${r.rentalCode ? ` · ${r.rentalCode}` : ""}`,
          "Valor pago": brl(value),
          "Atenção — valor diferente do pedido": Math.abs(value - r.amount) >= 0.005 ? `pedido de ${brl(r.amount)}` : null,
          Data: data.data,
          Observação: data.observacao || null,
          "Aviso no WhatsApp": data.avisar_no_whatsapp === false ? "não" : "sim, para o cliente",
        },
        payload: { id: r.id, paidAt: data.data, paidAmount: value, note: data.observacao ?? null, notify: data.avisar_no_whatsapp !== false },
      };
    },
    async execute(payload, ctx) {
      const p = payload as { id: string; paidAt: string; paidAmount: number; note: string | null; notify?: boolean };
      const r = await container.reimbursements.markPaid(p.id, ctx.userId, {
        paidAt: new Date(`${p.paidAt}T00:00:00Z`),
        paidAmount: p.paidAmount,
        note: p.note,
      });
      let aviso: string | null = null;
      if (p.notify) {
        // The record stays even when WhatsApp fails: the screen has "Avisar no WhatsApp" to try again.
        const { notifyReimbursementPaid } = await import("@/lib/paid-notices");
        aviso = await notifyReimbursementPaid(r.id).then(
          (n) => `cliente avisado no WhatsApp${n.files ? ` (com ${n.files} comprovante(s))` : ""}`,
          (e: Error) => `não consegui avisar no WhatsApp: ${e.message}`,
        );
      }
      return { reembolso_id: r.id, situacao: "Pago", pago_em: day(r.paidAt), valor_pago: r.paidAmount, aviso };
    },
  },
  {
    name: "recusar_reembolso",
    title: "Recusar reembolso",
    description: `Recusa um pedido de reembolso (em análise ou aprovado e ainda não pago). O cliente lê o motivo e pode corrigir e pedir de novo: faltou (${REIMBURSEMENT_MISSING_ITEMS.map((i) => `${i.code} = ${i.label}`).join(", ")}) e/ou motivo em texto. ${CONFIRM_NOTE}`,
    kind: "write",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        reembolso_id: { type: "string" },
        faltou: { type: "array", items: { type: "string", enum: [...MISSING_CODES] } },
        motivo: { type: "string" },
      },
      required: ["reembolso_id"],
    },
    async prepare(input) {
      const data = parse(rejectSchema, input);
      const r = await mustFind(data.reembolso_id);
      if (!isRejectable(r)) throw new ValidationError("Este pedido já foi analisado e não pode ser recusado.");
      const note = composeRejectionNote(data.faltou ?? [], data.motivo ?? "");
      if (note.length < 3) throw new ValidationError("Diga o que faltou ou o motivo da recusa.");
      return {
        summary: `Recusar o reembolso de ${r.customerName ?? "cliente"} (${brl(r.amount)}): ${note}`,
        details: {
          Pedido: `${r.customerName ?? "Cliente"} · ${brl(r.amount)}${r.rentalCode ? ` · ${r.rentalCode}` : ""}`,
          Situação: label({ PENDING: "Aguardando análise", APPROVED: "Aprovado · aguardando pagamento" }, r.status),
          "O cliente vai ler": note,
        },
        payload: { id: r.id, note },
      };
    },
    async execute(payload, ctx) {
      const p = payload as { id: string; note: string };
      const r = await container.reimbursements.reject(p.id, ctx.userId, p.note);
      return { reembolso_id: r.id, situacao: "Recusado", motivo: r.staffNote };
    },
  },
];
