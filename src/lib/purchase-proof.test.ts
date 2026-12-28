import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MISSING_PAYMENT_PROOF, MISSING_RECEIPT, purchaseProofErrors } from "./purchase-proof";

describe("nota ou recibo + comprovante de pagamento", () => {
  it("os dois são obrigatórios", () => {
    assert.deepEqual(purchaseProofErrors({ receipts: 0, paymentProofs: 0 }), {
      receipt: MISSING_RECEIPT,
      paymentProof: MISSING_PAYMENT_PROOF,
    });
    assert.deepEqual(purchaseProofErrors({ receipts: 1, paymentProofs: 0 }), { paymentProof: MISSING_PAYMENT_PROOF });
    assert.deepEqual(purchaseProofErrors({ receipts: 0, paymentProofs: 1 }), { receipt: MISSING_RECEIPT });
    assert.deepEqual(purchaseProofErrors({ receipts: 1, paymentProofs: 1 }), {});
  });
  it("reembolso de manutenção registrada: a nota já está nela, falta só o comprovante", () => {
    assert.deepEqual(purchaseProofErrors({ receipts: 0, paymentProofs: 1 }, { receiptOnRecord: true }), {});
    assert.deepEqual(purchaseProofErrors({ receipts: 0, paymentProofs: 0 }, { receiptOnRecord: true }), {
      paymentProof: MISSING_PAYMENT_PROOF,
    });
  });
});
