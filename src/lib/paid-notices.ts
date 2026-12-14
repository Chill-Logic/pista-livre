import type { PartnerContract } from "@/core/partners/partner.entity";
import { monthLabelOf } from "@/core/partners/partner-payout";
import { partnerPayoutPaidText, reimbursementPaidText } from "@/core/notifications/paid-notice-texts";
import { canonicalPhone } from "@/core/shared/phone";
import { ConflictError, NotFoundError, ProviderError } from "@/core/shared/errors";
import type { Document } from "@/core/documents/document.entity";
import type { WhatsAppMediaFile } from "@/core/whatsapp/whatsapp-bridge.port";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { monthPdf } from "@/lib/partner-statement/account-view";
import { addMessage, openOrContinue } from "@/lib/support/tickets";

/**
 * "Avisar no WhatsApp": tells the customer a refund was paid, or the partner a
 * payout was, by the bot's number in private — the text, then each file (the
 * statement PDF, the receipts). Called by the screen after the receipts are up
 * (and by the Livrinho after recording). `notifiedAt` marks it; sending again
 * is allowed (the screen says "Avisar de novo").
 */
export interface PaidNoticeResult {
  notifiedAt: Date;
  phone: string;
  files: number;
}

/** At most this many receipts go (a payout with 20 photos would flood the chat). */
const MAX_RECEIPTS = 5;

/** The customer's WhatsApp conversation, when the bot already talked to this number (handles @lid). */
async function knownChatId(phone: string): Promise<string | null> {
  const t = await prisma.supportTicket.findFirst({
    where: { phone: { in: [phone, phone.replace(/^55/, "")] } },
    orderBy: { openedAt: "desc" },
    select: { chatId: true },
  });
  return t?.chatId ?? null;
}

async function receiptFile(doc: Document): Promise<WhatsAppMediaFile | null> {
  const bytes = await container.documents.readFile(doc.storageKey);
  return bytes ? { fileName: doc.filename, mimeType: doc.contentType, bytes } : null;
}

/** Sends the text and the files; the text failing fails the whole notice, a file failing is reported. */
async function deliver(
  phone: string,
  text: string,
  files: WhatsAppMediaFile[],
  who: { customerId: string | null; name: string },
): Promise<number> {
  const chatId = await knownChatId(phone);
  let messageId: string | null;
  try {
    ({ messageId } = await container.whatsapp.sendDirect(phone, text, chatId));
  } catch (error) {
    throw new ProviderError(`O aviso não saiu pelo WhatsApp: ${(error as Error).message ?? "falha ao enviar"}`);
  }
  let sent = 0;
  const failed: string[] = [];
  for (const file of files) {
    try {
      await container.whatsapp.sendDirectMedia(phone, file, chatId);
      sent++;
    } catch {
      failed.push(file.fileName);
    }
  }
  // The Atendimento screen shows what the bot said, and the answer ("obrigado") continues this
  // conversation: the bot knows what it is about and says goodbye.
  try {
    const { ticket } = await openOrContinue({
      clientId: null,
      chatId: chatId ?? `${phone}@s.whatsapp.net`,
      phone,
      contactName: who.name,
      customerId: who.customerId,
      openedBy: "SYSTEM",
    });
    const note = files.length ? `\n\n[${sent} arquivo(s) enviado(s)]` : "";
    await addMessage(ticket.id, { author: "BOT", text: `${text}${note}`, externalId: messageId, delivery: "SENT" });
  } catch (error) {
    console.warn("[paid-notice] o aviso não ficou no atendimento:", (error as Error).message);
  }
  if (failed.length) {
    throw new ProviderError(`A mensagem saiu, mas ${failed.length === 1 ? "o arquivo" : "estes arquivos"} não: ${failed.join(", ")}. Tente avisar de novo.`);
  }
  return sent;
}

export async function notifyReimbursementPaid(id: string): Promise<PaidNoticeResult> {
  const r = await prisma.reimbursementRequest.findUnique({
    where: { id },
    include: {
      customer: { select: { id: true, name: true, phone: true, phoneKey: true } },
      rental: { select: { vehicle: { select: { plate: true } } } },
    },
  });
  if (!r) throw new NotFoundError("Reimbursement", id);
  if (r.status !== "PAID" || !r.paidAt) throw new ConflictError("Marque o reembolso como pago antes de avisar o cliente.");
  const phone = r.customer.phoneKey ?? canonicalPhone(r.customer.phone);
  if (!phone) throw new ConflictError("O cliente não tem um celular válido no cadastro.");

  // The payment receipts: what the team attached (never the customer's own receipts), from the moment it was paid.
  const since = (r.reviewedAt ?? r.paidAt).getTime() - 60_000;
  const docs = (await container.documents.listByOwner("REIMBURSEMENT", id))
    .filter((d) => !d.uploadedByCustomerId && (d.category?.slug === "comprovante" || d.createdAt.getTime() >= since))
    .slice(0, MAX_RECEIPTS);
  const files = (await Promise.all(docs.map(receiptFile))).filter((f): f is WhatsAppMediaFile => !!f);

  const text = reimbursementPaidText({
    customerName: r.customer.name,
    amount: Number(r.paidAmount ?? r.amount),
    paidAt: r.paidAt,
    reason: r.reason,
    vehicle: r.rental?.vehicle?.plate ?? null,
    receipts: files.length,
  });
  const sent = await deliver(phone, text, files, { customerId: r.customer.id, name: r.customer.name });
  const notifiedAt = new Date();
  await prisma.reimbursementRequest.update({ where: { id }, data: { notifiedAt } });
  return { notifiedAt, phone, files: sent };
}

export async function notifyPartnerPayout(contract: PartnerContract, paymentId: string): Promise<PaidNoticeResult> {
  const payment = await prisma.partnerPayoutPayment.findFirst({ where: { id: paymentId, contractId: contract.id } });
  if (!payment) throw new NotFoundError("PartnerPayoutPayment", paymentId);
  const partner = await container.partners.getById(contract.partnerId);
  const phone = canonicalPhone(partner.phone);
  if (!phone) throw new ConflictError("O parceiro não tem um celular válido no cadastro.");

  // The months this payout closed (its statement each); a payout that closed none is about its reference month.
  const closings = await prisma.partnerPayoutClosing.findMany({
    where: { paymentId },
    orderBy: [{ year: "asc" }, { month: "asc" }],
    select: { year: true, month: true },
  });
  const months = closings.length ? closings : [{ year: payment.referenceYear, month: payment.referenceMonth }];
  const statements: WhatsAppMediaFile[] = [];
  for (const m of months.slice(-3)) {
    const { pdf, fileName } = await monthPdf(contract, m, "partner");
    statements.push({ fileName, mimeType: "application/pdf", bytes: pdf });
  }
  const docs = (await container.documents.listByOwner("PARTNER_PAYOUT_PAYMENT", paymentId)).slice(0, MAX_RECEIPTS);
  const receipts = (await Promise.all(docs.map(receiptFile))).filter((f): f is WhatsAppMediaFile => !!f);

  const text = partnerPayoutPaidText({
    partnerName: partner.name,
    contractCode: contract.code,
    amount: Number(payment.amount),
    paidAt: payment.paidAt,
    months: months.map((m) => monthLabelOf(m.year, m.month).toLowerCase()),
    statements: statements.length,
    receipts: receipts.length,
  });
  const sent = await deliver(phone, text, [...statements, ...receipts], { customerId: null, name: partner.name });
  const notifiedAt = new Date();
  await prisma.partnerPayoutPayment.update({ where: { id: paymentId }, data: { notifiedAt } });
  return { notifiedAt, phone, files: sent };
}
