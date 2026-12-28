import { container } from "@/infra/container";

/**
 * What proves a purchase the customer paid (the team's request, 28/12/2026):
 * the invoice or receipt AND the payment proof — required on the refund he
 * asks, optional on the oil change he registers; portal and WhatsApp alike.
 */
export const MISSING_RECEIPT = "Envie a nota fiscal ou o recibo";
export const MISSING_PAYMENT_PROOF = "Envie o comprovante de pagamento";

/** Field errors ({} = complete). `receiptOnRecord`: the maintenance already has it. */
export function purchaseProofErrors(
  sent: { receipts: number; paymentProofs: number },
  opts: { receiptOnRecord?: boolean } = {},
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (sent.receipts === 0 && !opts.receiptOnRecord) errors.receipt = MISSING_RECEIPT;
  if (sent.paymentProofs === 0) errors.paymentProof = MISSING_PAYMENT_PROOF;
  return errors;
}

type ProofFile = { filename: string; contentType: string; body: Buffer };
type ProofOwner = "MAINTENANCE" | "REIMBURSEMENT";

/** The document type each owner has for the payment proof. */
const PAYMENT_SLUG: Record<ProofOwner, string> = {
  MAINTENANCE: "comprovante-de-transferencia",
  REIMBURSEMENT: "comprovante",
};

/**
 * Files both under their types. They are part of the record: if one can't be
 * stored, the files already up go away and the error is thrown for the caller
 * to undo the record.
 */
export async function attachPurchaseProof(
  owner: { type: ProofOwner; id: string },
  files: { receipts: ProofFile[]; paymentProofs: ProofFile[] },
  customerId: string,
): Promise<void> {
  const categories = await container.documentCategories.listForOwner(owner.type);
  const idOf = (slug: string) => categories.find((c) => c.slug === slug)?.id ?? null;
  const all = [
    ...files.receipts.map((file) => ({ file, categoryId: idOf("recibo") })),
    ...files.paymentProofs.map((file) => ({ file, categoryId: idOf(PAYMENT_SLUG[owner.type]) })),
  ];
  try {
    for (const { file, categoryId } of all) {
      await container.documents.attach({
        ownerType: owner.type,
        ownerId: owner.id,
        categoryId,
        ...file,
        uploadedByCustomerId: customerId,
      });
    }
  } catch (error) {
    await container.documents.deleteByOwner(owner.type, owner.id).catch(() => undefined);
    throw error;
  }
}
