import { z } from "zod";
import { assertCustomerMayUsePix } from "@/lib/wallet-access";
import type { AiToolInputSchema } from "@/core/ai-tools/ai-tool.entity";
import type { Rental } from "@/core/rentals/rental.entity";
import { allowsReimbursement, isRentalClosed, NO_REIMBURSEMENT_MESSAGE } from "@/core/rentals/rental.entity";
import type { PixKeyType } from "@/core/reimbursements/reimbursement.entity";
import { todayCalendarInBrasilia } from "@/core/shared/date";
import { ConflictError, NotFoundError, ValidationError } from "@/core/shared/errors";
import { attachPurchaseProof, purchaseProofErrors } from "@/lib/purchase-proof";
import { container } from "@/infra/container";
import { env } from "@/infra/config/env";
import { prisma } from "@/infra/db/prisma";
import { loadCustomerFinance } from "@/lib/customer-finance";
import {
  MAINTENANCE_REQUEST_STATUS_LABELS,
  MAINTENANCE_RULE_LABELS,
  RATE_PERIOD_LABELS,
  REIMBURSEMENT_STATUS_LABELS,
  RENTAL_STATUS_LABELS,
  paymentStatusLabel,
} from "@/lib/labels";
import { hitRateLimit } from "@/lib/rate-limit";
import { rentSituationOf } from "@/lib/ai-tools/tools/finance";

/**
 * What the Estagiário can do for a CUSTOMER on WhatsApp: the same things the
 * portal does, bound to the customer the phone belongs to. No tool takes a
 * customer id, and every id the model passes (a charge, a rental, a file) is
 * checked against that customer — another person's is "not found".
 * Writes go in two steps: `prepare` describes, the customer says "sim", then
 * `execute` runs (see support-chat.ts).
 */

export interface CustomerToolContext {
  customerId: string;
  ticketId: string;
  /** Files of this ticket (SUPPORT_TICKET documents) the model may use, by id. */
  fileIds: ReadonlySet<string>;
}

interface BaseTool {
  name: string;
  description: string;
  inputSchema: AiToolInputSchema;
  /** Subject for the report (SUPPORT_TOPICS key). */
  topic: string;
}
export interface CustomerReadTool extends BaseTool {
  kind: "read";
  run(input: unknown, ctx: CustomerToolContext): Promise<unknown>;
}
export interface CustomerWriteTool extends BaseTool {
  kind: "write";
  prepare(input: unknown, ctx: CustomerToolContext): Promise<{ summary: string; payload: unknown }>;
  execute(payload: unknown, ctx: CustomerToolContext): Promise<string>;
}
export type CustomerTool = CustomerReadTool | CustomerWriteTool;

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const day = (d: Date | string | null | undefined) => {
  if (!d) return null;
  const date = typeof d === "string" ? new Date(d) : d;
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10).split("-").reverse().join("/");
};

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const r = schema.safeParse(input ?? {});
  if (!r.success) throw new ValidationError(r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  return r.data;
}

const vehicleLabel = (r: Rental) => `${r.vehicle.brand} ${r.vehicle.model} ${r.vehicle.year} · ${r.vehicle.plate}`;

/**
 * The rental the customer means: the code they gave (LOC-… or the plate), or —
 * when they have only one open — that one. Another person's = not found.
 */
async function pickRental(customerId: string, ref: string | undefined, opts: { open: boolean }): Promise<Rental> {
  const rentals = await container.rentals.listByCustomer(customerId);
  const candidates = opts.open ? rentals.filter((r) => !isRentalClosed(r.status)) : rentals;
  if (ref) {
    const key = ref.trim().toUpperCase().replace(/[\s-]/g, "");
    const found = rentals.find(
      (r) => r.id === ref || r.code.replace(/-/g, "") === key || r.vehicle.plate.toUpperCase().replace(/[\s-]/g, "") === key,
    );
    if (!found) throw new NotFoundError("Rental", ref);
    if (opts.open && isRentalClosed(found.status)) throw new ConflictError("Essa locação já foi encerrada.");
    return found;
  }
  if (candidates.length === 1) return candidates[0];
  if (candidates.length === 0) {
    throw new ConflictError(opts.open ? "Você não tem locação em andamento." : "Não achei locação no seu cadastro.");
  }
  throw new ValidationError(
    `Você tem mais de uma locação. Diga qual: ${candidates.map((r) => `${r.code} (${r.vehicle.plate})`).join(", ")}.`,
  );
}

/** A file of THIS conversation (a photo the customer sent), with its bytes. */
async function ticketFile(ctx: CustomerToolContext, id: string) {
  if (!ctx.fileIds.has(id)) throw new ValidationError(`O anexo ${id} não é desta conversa.`);
  const doc = await prisma.document.findFirst({ where: { id, ownerType: "SUPPORT_TICKET", ownerId: ctx.ticketId } });
  if (!doc) throw new ValidationError(`O anexo ${id} não é desta conversa.`);
  return doc;
}

/** The required proofs of a purchase: which one is missing is said to the customer. */
async function proofFiles(ctx: CustomerToolContext, ids: { receiptId?: string; paymentProofId?: string }) {
  const errors = purchaseProofErrors({ receipts: ids.receiptId ? 1 : 0, paymentProofs: ids.paymentProofId ? 1 : 0 });
  if (Object.keys(errors).length) throw new ValidationError(`${Object.values(errors).join(". ")}.`, errors);
  return { receipt: await ticketFile(ctx, ids.receiptId!), paymentProof: await ticketFile(ctx, ids.paymentProofId!) };
}

type TicketFile = Awaited<ReturnType<typeof ticketFile>>;

/** The same files on the oil change, where they are optional. */
async function optionalProofFiles(ctx: CustomerToolContext, ids: { receiptId?: string | null; paymentProofId?: string | null }) {
  return {
    receipt: ids.receiptId ? await ticketFile(ctx, ids.receiptId) : null,
    paymentProof: ids.paymentProofId ? await ticketFile(ctx, ids.paymentProofId) : null,
  };
}

/** Files the proofs with the record (own bytes); throws when one can't be stored. */
async function copyProofs(
  owner: { type: "MAINTENANCE" | "REIMBURSEMENT"; id: string },
  files: { receipt: TicketFile | null; paymentProof: TicketFile | null },
  customerId: string,
) {
  const upload = async (d: TicketFile) => ({ filename: d.filename, contentType: d.contentType, body: await fileBytes(d) });
  await attachPurchaseProof(
    owner,
    {
      receipts: files.receipt ? [await upload(files.receipt)] : [],
      paymentProofs: files.paymentProof ? [await upload(files.paymentProof)] : [],
    },
    customerId,
  );
}

async function fileBytes(doc: { storageKey: string; filename: string }) {
  const body = await container.documents.readFile(doc.storageKey);
  if (!body) throw new ValidationError(`Não consegui ler o arquivo "${doc.filename}". Mande de novo, por favor.`);
  return body;
}

/** Copies a conversation file to a record (own bytes: deleting one never takes the other). */
async function copyFile(
  doc: { storageKey: string; filename: string; contentType: string },
  to: { ownerType: "REIMBURSEMENT" | "MAINTENANCE_REQUEST" | "MAINTENANCE"; ownerId: string; categorySlug: string },
  customerId: string,
) {
  const categories = await container.documentCategories.listForOwner(to.ownerType);
  const category = categories.find((c) => c.slug === to.categorySlug) ?? null;
  await container.documents.attach({
    ownerType: to.ownerType,
    ownerId: to.ownerId,
    categoryId: category?.id ?? null,
    filename: doc.filename,
    contentType: doc.contentType,
    body: await fileBytes(doc),
    uploadedByCustomerId: customerId,
  });
}

const mileage = z.coerce
  .number({ message: "informe o km do painel" })
  .int()
  .positive("informe o km do painel")
  .max(9_999_999);
const fileId = z.string().trim().min(1).max(60);

const PIX_TYPES = ["CPF", "CNPJ", "EMAIL", "PHONE", "EVP"] as const;
const PIX_TYPE_LABEL: Record<string, string> = { CPF: "CPF", CNPJ: "CNPJ", EMAIL: "e-mail", PHONE: "celular", EVP: "chave aleatória" };

// ─── reads ───────────────────────────────────────────────────────────────────

const myRentals: CustomerReadTool = {
  name: "minhas_locacoes",
  kind: "read",
  topic: "locacao",
  description:
    "As locações do cliente: código, veículo e placa, situação, valor e periodicidade, início/fim e quem cuida da manutenção.",
  inputSchema: { type: "object", properties: {} },
  async run(_input, ctx) {
    const rentals = await container.rentals.listByCustomer(ctx.customerId);
    return rentals.map((r) => ({
      locacao: r.code,
      veiculo: vehicleLabel(r),
      situacao: RENTAL_STATUS_LABELS[r.status] ?? r.status,
      valor: `${brl(r.rate)} ${(RATE_PERIOD_LABELS[r.ratePeriod] ?? r.ratePeriod).toLowerCase()}`,
      inicio: day(r.startDate),
      fim: day(r.endDate),
      manutencao: MAINTENANCE_RULE_LABELS[r.maintenanceRule] ?? r.maintenanceRule,
      pode_pedir_reembolso: allowsReimbursement(r),
    }));
  },
};

const myCharges: CustomerReadTool = {
  name: "minhas_cobrancas",
  kind: "read",
  topic: "cobrancas",
  description:
    "As cobranças do cliente (as mesmas do portal): id, descrição, vencimento, situação, valor de hoje (com multa/juros quando houver) e se está em aberto. Por padrão só as em aberto; todas=true traz as pagas também (as 15 mais recentes). Para pagar: link_para_pagar com o id.",
  inputSchema: {
    type: "object",
    properties: { todas: { type: "boolean", description: "true = inclui as pagas" } },
  },
  async run(input, ctx) {
    const q = parse(z.object({ todas: z.boolean().optional() }), input);
    const rentals = await container.rentals.listByCustomer(ctx.customerId);
    const { chargeRows } = await loadCustomerFinance(ctx.customerId, rentals);
    const rows = chargeRows.filter((r) => q.todas || r.open).slice(0, 15);
    if (rows.length === 0) return { aviso: q.todas ? "Nenhuma cobrança." : "Nenhuma cobrança em aberto." };
    return rows.map((r) => ({
      id: r.payment?.id ?? null,
      descricao: r.title,
      vencimento: day(r.dueDate),
      situacao: paymentStatusLabel(r.status),
      em_aberto: r.open,
      valor: brl(r.amounts.amount),
      pago_em: day(r.paidAt),
      locacao: r.meta,
      ...(r.open && !r.payment ? { aviso: "sem link pelo sistema: a equipe manda" } : {}),
    }));
  },
};

const payLink: CustomerReadTool = {
  name: "link_para_pagar",
  kind: "read",
  topic: "pagamento",
  description:
    "O link para pagar UMA cobrança em aberto (PIX, e cartão quando a cobrança aceita). Passe o id que minhas_cobrancas devolveu. Mande o link inteiro na resposta.",
  inputSchema: {
    type: "object",
    properties: { cobranca_id: { type: "string", description: "id de minhas_cobrancas" } },
    required: ["cobranca_id"],
  },
  async run(input, ctx) {
    const q = parse(z.object({ cobranca_id: z.string().trim().min(1).max(60) }), input);
    const charge = await container.billing.findPaymentById(q.cobranca_id);
    const owner = charge?.customerId ?? null;
    if (!charge || owner !== ctx.customerId) throw new NotFoundError("Payment", q.cobranca_id);
    const link = await container.paymentLinks.linkForCharge(q.cobranca_id, null);
    return { link: `${env.SPA_CLIENTE_URL.replace(/\/+$/, "")}/pagar/${link.token}` };
  },
};

const myStatement: CustomerReadTool = {
  name: "meu_extrato",
  kind: "read",
  topic: "extrato",
  description:
    "A situação do aluguel pelo extrato (o mesmo do portal): ciclo de hoje, dias e valor em atraso, saldo devedor, pago até, próximo vencimento, último pagamento e débitos em aberto. Nunca some cobranças: use este. locacao = código ou placa (opcional com uma só locação).",
  inputSchema: { type: "object", properties: { locacao: { type: "string" } } },
  async run(input, ctx) {
    const q = parse(z.object({ locacao: z.string().trim().max(40).optional() }), input);
    const rental = await pickRental(ctx.customerId, q.locacao, { open: false });
    const situation = await rentSituationOf({ id: rental.id, code: rental.code, status: rental.status });
    return {
      ...situation,
      extrato_completo: `${env.SPA_CLIENTE_URL.replace(/\/+$/, "")}/locacoes/${rental.id}/extrato`,
    };
  },
};

const myReimbursements: CustomerReadTool = {
  name: "meus_reembolsos",
  kind: "read",
  topic: "reembolso",
  description: "Os pedidos de reembolso do cliente (os 10 mais recentes): valor, motivo, situação, o que a equipe respondeu e quando foi pago.",
  inputSchema: { type: "object", properties: {} },
  async run(_input, ctx) {
    const rows = (await container.reimbursements.listByCustomer(ctx.customerId))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, 10);
    if (rows.length === 0) return { aviso: "Nenhum pedido de reembolso." };
    return rows.map((r) => ({
      pedido_em: day(r.createdAt),
      valor: brl(r.amount),
      motivo: r.reason,
      situacao: REIMBURSEMENT_STATUS_LABELS[r.status] ?? r.status,
      resposta_da_equipe: r.staffNote,
      pago_em: day(r.paidAt),
    }));
  },
};

const myMaintenanceRequests: CustomerReadTool = {
  name: "meus_pedidos_de_manutencao",
  kind: "read",
  topic: "manutencao",
  description: "Os pedidos de manutenção do cliente (os 10 mais recentes): o que pediu, km, situação e o motivo quando foi dispensado.",
  inputSchema: { type: "object", properties: {} },
  async run(_input, ctx) {
    const views = (await container.maintenanceRequests.list({ customerId: ctx.customerId })).slice(0, 10);
    if (views.length === 0) return { aviso: "Nenhum pedido de manutenção." };
    return views.map((v) => ({
      pedido_em: day(v.createdAt),
      tipo: v.kind === "PREVENTIVE" ? "Preventiva" : v.kind === "CORRECTIVE" ? "Corretiva" : v.kind,
      descricao: v.description,
      km: v.mileage,
      situacao: MAINTENANCE_REQUEST_STATUS_LABELS[v.status] ?? v.status,
      motivo_da_dispensa: v.status === "DISMISSED" ? v.resolutionNote : null,
      virou_manutencao_em: v.maintenance ? day(v.maintenance.performedAt) : null,
    }));
  },
};

const myInvoices: CustomerReadTool = {
  name: "minhas_notas_fiscais",
  kind: "read",
  topic: "notas",
  description: "As notas fiscais AUTORIZADAS do cliente (as 10 mais recentes): número, valor, data, locação e o link do PDF.",
  inputSchema: { type: "object", properties: {} },
  async run(_input, ctx) {
    const rentals = await container.rentals.listByCustomer(ctx.customerId);
    const { authorizedInvoices, rentalCodeById } = await loadCustomerFinance(ctx.customerId, rentals);
    if (authorizedInvoices.length === 0) return { aviso: "Nenhuma nota fiscal emitida." };
    return authorizedInvoices.slice(0, 10).map((i) => ({
      numero: i.number,
      valor: brl(i.value),
      data: day(i.effectiveDate),
      descricao: i.serviceDescription,
      locacao: i.externalReference ? (rentalCodeById.get(i.externalReference) ?? null) : null,
      pdf: i.pdfUrl,
    }));
  },
};

const myWallet: CustomerReadTool = {
  name: "minha_carteira",
  kind: "read",
  topic: "carteira",
  description: "As chaves pix do cliente (para onde vão os reembolsos): id, tipo, titular, banco e qual é a padrão.",
  inputSchema: { type: "object", properties: {} },
  async run(_input, ctx) {
    const methods = (await container.wallet.listByCustomer(ctx.customerId)).filter((m) => m.type === "PIX" && m.active);
    if (methods.length === 0) return { aviso: "Nenhuma chave pix cadastrada (cadastrar_chave_pix)." };
    return methods.map((m) => ({
      id: m.id,
      tipo: PIX_TYPE_LABEL[m.pixKeyType ?? ""] ?? m.pixKeyType,
      titular: m.ownerName,
      banco: m.bank,
      padrao: m.isDefault,
    }));
  },
};

// ─── writes (prepare → "sim" → execute) ──────────────────────────────────────

const reimbursementInput = z.object({
  locacao: z.string().trim().max(40).optional(),
  valor: z.coerce.number().positive("informe o valor").max(100_000),
  motivo: z.string().trim().min(3, "diga o que foi pago").max(500),
  km: mileage,
  foto_painel_anexo_id: fileId,
  nota_ou_recibo_anexo_id: fileId.optional(),
  comprovante_pagamento_anexo_id: fileId.optional(),
  outros_anexos_ids: z.array(fileId).max(5).optional(),
  chave_pix_id: z.string().trim().max(60).optional(),
});
type ReimbursementPayload = {
  rentalId: string;
  amount: number;
  reason: string;
  mileage: number;
  walletMethodId: string;
  photoId: string;
  receiptId: string;
  paymentProofId: string;
  /** Any other file he sent for the request. */
  receiptIds: string[];
};

const askReimbursement: CustomerWriteTool = {
  name: "pedir_reembolso",
  kind: "write",
  topic: "reembolso",
  description:
    "Monta o pedido de reembolso de algo que o cliente pagou do bolso no veículo (o mesmo do portal). Exige: valor, motivo, km do painel e a FOTO DO PAINEL (anexo_id de uma foto que ele mandou nesta conversa), a NOTA FISCAL ou RECIBO e o COMPROVANTE DE PAGAMENTO (pix, cartão…), cada um com o seu anexo_id; se um só arquivo mostra a compra e o pagamento, use o mesmo nos dois. Não troque um pelo outro: faltou, peça. O dinheiro vai para a chave pix padrão da carteira (ou chave_pix_id). Não grava: mostra o resumo e espera o cliente dizer sim.",
  inputSchema: {
    type: "object",
    properties: {
      locacao: { type: "string", description: "Código ou placa (opcional com uma só locação)" },
      valor: { type: "number" },
      motivo: { type: "string" },
      km: { type: "number", description: "Km que está no painel" },
      foto_painel_anexo_id: { type: "string" },
      nota_ou_recibo_anexo_id: { type: "string", description: "Nota fiscal ou recibo da compra/serviço" },
      comprovante_pagamento_anexo_id: { type: "string", description: "Comprovante do pagamento (pix, cartão…)" },
      outros_anexos_ids: { type: "array", items: { type: "string" }, description: "Outros arquivos do pedido (opcional)" },
      chave_pix_id: { type: "string", description: "id de minha_carteira (padrão: a chave padrão)" },
    },
    required: ["valor", "motivo", "km", "foto_painel_anexo_id", "nota_ou_recibo_anexo_id", "comprovante_pagamento_anexo_id"],
  },
  async prepare(input, ctx) {
    const q = parse(reimbursementInput, input);
    const rental = await pickRental(ctx.customerId, q.locacao, { open: true });
    if (!allowsReimbursement(rental)) {
      throw new ConflictError(NO_REIMBURSEMENT_MESSAGE);
    }
    const methods = (await container.wallet.listByCustomer(ctx.customerId)).filter(
      (m) => m.type === "PIX" && m.active && m.pixKey && m.pixKeyType,
    );
    const method = q.chave_pix_id ? methods.find((m) => m.id === q.chave_pix_id) : (methods.find((m) => m.isDefault) ?? methods[0]);
    if (!method) {
      throw new ConflictError("Você ainda não tem chave pix cadastrada. Me mande a chave (e o tipo: CPF, celular, e-mail…) que eu cadastro antes.");
    }
    const photo = await ticketFile(ctx, q.foto_painel_anexo_id);
    if (!photo.contentType.startsWith("image/")) throw new ValidationError("A foto do painel precisa ser uma imagem.");
    const proofs = await proofFiles(ctx, { receiptId: q.nota_ou_recibo_anexo_id, paymentProofId: q.comprovante_pagamento_anexo_id });
    const used = new Set([photo.id, proofs.receipt.id, proofs.paymentProof.id]);
    const others = await Promise.all((q.outros_anexos_ids ?? []).filter((id) => !used.has(id)).map((id) => ticketFile(ctx, id)));
    const payload: ReimbursementPayload = {
      rentalId: rental.id,
      amount: Math.round(q.valor * 100) / 100,
      reason: q.motivo,
      mileage: q.km,
      walletMethodId: method.id,
      photoId: photo.id,
      receiptId: proofs.receipt.id,
      paymentProofId: proofs.paymentProof.id,
      receiptIds: others.map((r) => r.id),
    };
    return {
      summary: [
        `Pedido de reembolso de ${brl(payload.amount)} (${rental.code}, ${rental.vehicle.plate})`,
        `Motivo: ${q.motivo}`,
        `Km do painel: ${q.km.toLocaleString("pt-BR")} (com a foto do painel)`,
        `Nota ou recibo: ${proofs.receipt.filename}`,
        `Comprovante de pagamento: ${proofs.paymentProof.filename}`,
        others.length ? `Mais ${others.length} arquivo(s)` : "",
        `Vai para a chave pix de ${method.ownerName ?? "você"}${method.bank ? ` (${method.bank})` : ""}`,
      ]
        .filter(Boolean)
        .join("\n"),
      payload,
    };
  },
  async execute(raw, ctx) {
    const p = raw as ReimbursementPayload;
    const rental = await pickRental(ctx.customerId, p.rentalId, { open: true });
    // Turned off between the summary and his "sim": same answer as before it.
    if (!allowsReimbursement(rental)) throw new ConflictError(NO_REIMBURSEMENT_MESSAGE);
    const method = await container.wallet.getOwned(p.walletMethodId, ctx.customerId);
    if (method.type !== "PIX" || !method.pixKey || !method.pixKeyType) throw new ValidationError("Chave pix inválida.");
    const photo = await ticketFile(ctx, p.photoId);
    const proofs = await proofFiles(ctx, p);
    const r = await container.reimbursements.request({
      customerId: ctx.customerId,
      rentalId: rental.id,
      maintenanceId: null,
      walletMethodId: method.id,
      pixOwnerName: method.ownerName,
      amount: p.amount,
      mileage: p.mileage,
      reason: p.reason,
      pixKey: method.pixKey,
      pixKeyType: method.pixKeyType,
    });
    try {
      await copyFile(photo, { ownerType: "REIMBURSEMENT", ownerId: r.id, categorySlug: "painel-hodometro" }, ctx.customerId);
      await copyProofs({ type: "REIMBURSEMENT", id: r.id }, proofs, ctx.customerId);
    } catch (error) {
      // Without the photo and the proofs the request doesn't stand (the portal's rule).
      await container.reimbursements.deleteRequest(r.id).catch(() => undefined);
      throw error;
    }
    for (const id of p.receiptIds) {
      const doc = await ticketFile(ctx, id).catch(() => null);
      if (doc) await copyFile(doc, { ownerType: "REIMBURSEMENT", ownerId: r.id, categorySlug: "outro" }, ctx.customerId).catch(() => undefined);
    }
    // Every file is in: the team is told now (with the receipts counted).
    await container.reimbursements.submit(r.id);
    return `Pedido de reembolso de ${brl(r.amount)} enviado. A equipe analisa e você acompanha por aqui ou no portal.`;
  },
};

const maintenanceInput = z.object({
  locacao: z.string().trim().max(40).optional(),
  tipo: z.enum(["PREVENTIVE", "CORRECTIVE"], { message: "preventiva (revisão) ou corretiva (quebrou/deu problema)" }),
  descricao: z.string().trim().min(3, "diga o que precisa ser feito").max(1000),
  km: mileage,
  foto_painel_anexo_id: fileId,
  fotos_anexo_ids: z.array(fileId).max(10).optional(),
});
type MaintenancePayload = {
  rentalId: string;
  kind: "PREVENTIVE" | "CORRECTIVE";
  description: string;
  mileage: number;
  photoId: string;
  photoIds: string[];
};

const askMaintenance: CustomerWriteTool = {
  name: "pedir_manutencao",
  kind: "write",
  topic: "manutencao",
  description:
    "Monta o pedido de manutenção do veículo (o mesmo do portal): tipo PREVENTIVE (revisão por km, troca de óleo feita pela equipe) ou CORRECTIVE (quebrou, barulho, problema), o que precisa, km do painel e a FOTO DO PAINEL (anexo_id); outras fotos do problema são opcionais. Não grava: mostra o resumo e espera o sim.",
  inputSchema: {
    type: "object",
    properties: {
      locacao: { type: "string" },
      tipo: { type: "string", enum: ["PREVENTIVE", "CORRECTIVE"] },
      descricao: { type: "string" },
      km: { type: "number" },
      foto_painel_anexo_id: { type: "string" },
      fotos_anexo_ids: { type: "array", items: { type: "string" } },
    },
    required: ["tipo", "descricao", "km", "foto_painel_anexo_id"],
  },
  async prepare(input, ctx) {
    const q = parse(maintenanceInput, input);
    const rental = await pickRental(ctx.customerId, q.locacao, { open: true });
    const photo = await ticketFile(ctx, q.foto_painel_anexo_id);
    if (!photo.contentType.startsWith("image/")) throw new ValidationError("A foto do painel precisa ser uma imagem.");
    const photos = await Promise.all((q.fotos_anexo_ids ?? []).filter((id) => id !== photo.id).map((id) => ticketFile(ctx, id)));
    const payload: MaintenancePayload = {
      rentalId: rental.id,
      kind: q.tipo,
      description: q.descricao,
      mileage: q.km,
      photoId: photo.id,
      photoIds: photos.map((p) => p.id),
    };
    return {
      summary: [
        `Pedido de manutenção ${q.tipo === "PREVENTIVE" ? "preventiva" : "corretiva"} do ${vehicleLabel(rental)}`,
        `O que precisa: ${q.descricao}`,
        `Km do painel: ${q.km.toLocaleString("pt-BR")} (com a foto do painel)`,
        photos.length ? `${photos.length} foto(s) do problema` : "",
      ]
        .filter(Boolean)
        .join("\n"),
      payload,
    };
  },
  async execute(raw, ctx) {
    const p = raw as MaintenancePayload;
    const rental = await pickRental(ctx.customerId, p.rentalId, { open: true });
    const photo = await ticketFile(ctx, p.photoId);
    const created = await container.maintenanceRequests.create({
      vehicleId: rental.vehicle.id,
      rentalId: rental.id,
      origin: "CUSTOMER",
      kind: p.kind,
      description: p.description,
      mileage: p.mileage,
      requestedByCustomerId: ctx.customerId,
    });
    await copyFile(photo, { ownerType: "MAINTENANCE_REQUEST", ownerId: created.id, categorySlug: "painel-hodometro" }, ctx.customerId);
    for (const id of p.photoIds) {
      const doc = await ticketFile(ctx, id).catch(() => null);
      if (doc) await copyFile(doc, { ownerType: "MAINTENANCE_REQUEST", ownerId: created.id, categorySlug: "foto" }, ctx.customerId).catch(() => undefined);
    }
    await container.maintenanceRequests.submit(created.id);
    return "Pedido de manutenção enviado. A equipe já foi avisada e combina com você por aqui.";
  },
};

const oilInput = z.object({
  locacao: z.string().trim().max(40).optional(),
  km: mileage.optional(),
  foto_painel_anexo_id: fileId.optional(),
  data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "AAAA-MM-DD").optional(),
  nota_ou_recibo_anexo_id: fileId.optional(),
  comprovante_pagamento_anexo_id: fileId.optional(),
});
type OilPayload = {
  rentalId: string;
  mileage: number | null;
  performedAt: string;
  photoId: string | null;
  receiptId: string | null;
  paymentProofId: string | null;
};

const registerOil: CustomerWriteTool = {
  name: "registrar_troca_de_oleo",
  kind: "write",
  topic: "oleo",
  description:
    "Registra a troca de óleo que o PRÓPRIO cliente fez (só em locação em que o óleo é por conta dele; nas outras, a troca é pedida à equipe com pedir_manutencao PREVENTIVE). Nada é obrigatório: km do painel, FOTO DO PAINEL, nota fiscal ou recibo, comprovante de pagamento (anexo_id do que ele mandou) e data (AAAA-MM-DD, padrão hoje). Peça o km e a foto do painel UMA vez; se ele não tiver ou não quiser, registre assim mesmo. Não grava: mostra o resumo e espera o sim.",
  inputSchema: {
    type: "object",
    properties: {
      locacao: { type: "string" },
      km: { type: "number" },
      foto_painel_anexo_id: { type: "string" },
      data: { type: "string", description: "AAAA-MM-DD" },
      nota_ou_recibo_anexo_id: { type: "string", description: "Nota fiscal ou recibo da troca" },
      comprovante_pagamento_anexo_id: { type: "string", description: "Comprovante do pagamento (pix, cartão…)" },
    },
  },
  async prepare(input, ctx) {
    const q = parse(oilInput, input);
    const rental = await pickRental(ctx.customerId, q.locacao, { open: true });
    if (rental.maintenanceRule !== "CUSTOMER_OIL") {
      throw new ConflictError("Nesta locação a troca de óleo é feita pela equipe: posso abrir um pedido de manutenção preventiva.");
    }
    const today = todayCalendarInBrasilia();
    const performedAt = q.data ? new Date(`${q.data}T00:00:00Z`) : today;
    if (Number.isNaN(performedAt.getTime()) || performedAt.getTime() > today.getTime()) {
      throw new ValidationError("A data da troca precisa ser hoje ou antes.");
    }
    const photo = q.foto_painel_anexo_id ? await ticketFile(ctx, q.foto_painel_anexo_id) : null;
    if (photo && !photo.contentType.startsWith("image/")) throw new ValidationError("A foto do painel precisa ser uma imagem.");
    const proofs = await optionalProofFiles(ctx, { receiptId: q.nota_ou_recibo_anexo_id, paymentProofId: q.comprovante_pagamento_anexo_id });
    return {
      summary: [
        `Troca de óleo do ${vehicleLabel(rental)} em ${day(performedAt)}`,
        `Km do painel: ${q.km ? q.km.toLocaleString("pt-BR") : "não informado"} (${photo ? "com" : "sem"} a foto do painel)`,
        proofs.receipt ? `Nota ou recibo: ${proofs.receipt.filename}` : "",
        proofs.paymentProof ? `Comprovante de pagamento: ${proofs.paymentProof.filename}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
      payload: {
        rentalId: rental.id,
        mileage: q.km ?? null,
        performedAt: performedAt.toISOString().slice(0, 10),
        photoId: photo?.id ?? null,
        receiptId: proofs.receipt?.id ?? null,
        paymentProofId: proofs.paymentProof?.id ?? null,
      } satisfies OilPayload,
    };
  },
  async execute(raw, ctx) {
    const p = raw as OilPayload;
    const rental = await pickRental(ctx.customerId, p.rentalId, { open: true });
    if (rental.maintenanceRule !== "CUSTOMER_OIL") throw new ConflictError("Nesta locação a troca de óleo é feita pela equipe.");
    const photo = p.photoId ? await ticketFile(ctx, p.photoId) : null;
    const proofs = await optionalProofFiles(ctx, p);
    const maintenance = await container.maintenances.createCustomerOilChange({
      vehicleId: rental.vehicle.id,
      rentalId: rental.id,
      type: "PREVENTIVE",
      performedAt: new Date(`${p.performedAt}T00:00:00Z`),
      services: ["FLUIDS"],
      mileage: p.mileage,
      cost: null,
      description: "Troca de óleo (registrada pelo cliente no WhatsApp)",
      performedByCustomerId: ctx.customerId,
      // CUSTOMER_OIL rule: the customer pays the oil, no reimbursement.
      paidBy: "CUSTOMER",
    });
    try {
      if (photo) await copyFile(photo, { ownerType: "MAINTENANCE", ownerId: maintenance.id, categorySlug: "painel-hodometro" }, ctx.customerId);
      await copyProofs({ type: "MAINTENANCE", id: maintenance.id }, proofs, ctx.customerId);
    } catch (error) {
      // A file he sent could not be stored: undo it (the portal's rule).
      await container.maintenances.delete(maintenance.id).catch(() => undefined);
      throw error;
    }
    return "Troca de óleo registrada. Obrigado!";
  },
};

const pixInput = z.object({
  tipo: z.enum(PIX_TYPES, { message: "CPF, CNPJ, EMAIL, PHONE (celular) ou EVP (aleatória)" }),
  chave: z.string().trim().min(3).max(120),
});

const registerPix: CustomerWriteTool = {
  name: "cadastrar_chave_pix",
  kind: "write",
  topic: "carteira",
  description:
    "Cadastra uma chave pix na carteira do cliente (para onde vão os reembolsos). tipo: CPF, CNPJ, EMAIL, PHONE (celular) ou EVP (aleatória). A chave é conferida no banco central antes: o resumo mostra o titular e o banco para o cliente confirmar com sim.",
  inputSchema: {
    type: "object",
    properties: { tipo: { type: "string", enum: [...PIX_TYPES] }, chave: { type: "string" } },
    required: ["tipo", "chave"],
  },
  async prepare(input, ctx) {
    const q = parse(pixInput, input);
    await assertCustomerMayUsePix(ctx.customerId);
    // Same throttle as the portal (the lookup is free but rate-limited at the provider).
    if (!hitRateLimit(`dict:customer:${ctx.customerId}`, { limit: 15, windowMs: 60_000 }).allowed) {
      throw new ValidationError("Muitas consultas. Aguarde um instante.");
    }
    const owner = await container.wallet.previewPixKey(q.tipo as PixKeyType, q.chave);
    if (!owner) throw new ValidationError("Não encontrei essa chave pix. Confira o tipo e o número.");
    return {
      summary: `Cadastrar a chave pix (${PIX_TYPE_LABEL[q.tipo]}) de ${owner.ownerName}${owner.bank ? ` — ${owner.bank}` : ""}${owner.ownerDocument ? ` (${owner.ownerDocument})` : ""}`,
      payload: { tipo: q.tipo, chave: q.chave },
    };
  },
  async execute(raw, ctx) {
    const q = parse(pixInput, raw);
    const method = await container.wallet.addPixMethod({
      customerId: ctx.customerId,
      pixKey: q.chave,
      pixKeyType: q.tipo as PixKeyType,
      label: "WhatsApp",
    });
    return `Chave pix de ${method.ownerName ?? "você"} cadastrada.`;
  },
};

export const CUSTOMER_TOOLS: CustomerTool[] = [
  myRentals,
  myCharges,
  payLink,
  myStatement,
  myReimbursements,
  myMaintenanceRequests,
  myInvoices,
  myWallet,
  askReimbursement,
  askMaintenance,
  registerOil,
  registerPix,
];

/** Asks for the team (not a write: nothing to confirm). Handled in support-chat.ts. */
export const ASK_TEAM_TOOL: { name: string; description: string; inputSchema: AiToolInputSchema } = {
  name: "falar_com_a_equipe",
  description:
    "Chama alguém da equipe para continuar o atendimento por aqui. Use quando o cliente pedir para falar com uma pessoa, quando o pedido não estiver nas suas ferramentas (negociar dívida, contestar valor, devolver o veículo, acidente, multa, contrato, outro assunto), quando ele estiver insatisfeito, ou quando uma ferramenta falhar e você não conseguir resolver. motivo = o assunto em uma frase.",
  inputSchema: {
    type: "object",
    properties: { motivo: { type: "string" } },
    required: ["motivo"],
  },
};

/** Closes the conversation (not a write: nothing to confirm). Handled in support-chat.ts. */
export const CLOSE_TOOL: { name: string; description: string; inputSchema: AiToolInputSchema } = {
  name: "encerrar_atendimento",
  description:
    "Encerra o atendimento depois da sua despedida. Use quando o cliente agradecer, se despedir ou disser que era só isso, DE QUALQUER JEITO (obrigado, obg, obgd, vlw, tmj, 👍, \"blz\", \"ok, valeu\", \"tá certo, brigado\"…), e não houver pergunta nem pedido em aberto. Não use se ele perguntar ou pedir algo junto (\"obrigado, e o boleto?\"), nem com pedido esperando o \"sim\". Depois de chamar, responda só com uma despedida curta e cordial.",
  inputSchema: { type: "object", properties: {} },
};
