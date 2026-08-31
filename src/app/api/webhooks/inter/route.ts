import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { toErrorResponse } from "@/lib/http";

/**
 * Banco Inter banking webhook (pix-pagamento). Inter has no shared secret/HMAC
 * on the callback, so we DON'T trust the payload for the status: it only tells us
 * which transfers changed, and `reconcileTransfer` re-reads the authoritative
 * status from Inter (mTLS + token) for transfers that are actually OURS. That
 * makes a spoofed callback harmless (worst case: a legit re-check of our own
 * transfer). Idempotency + audit go through the WebhookService, keyed by a hash
 * of the body so a repeat delivery is a no-op but a real change reprocesses.
 */
export async function POST(req: Request) {
  const rawBody = await req.text();

  try {
    const { transferIds } =
      await container.bankProvider.parseTransferWebhook(rawBody);
    // Non-PII diagnostic: how many transfers the callback referenced (never the
    // body — it carries pix keys / endToEnd).
    console.log("[inter] webhook recebido:", transferIds.length, "transferência(s)");

    const eventId = `inter:${createHash("sha256").update(rawBody).digest("hex")}`;

    const outcome = await container.webhooks.ingest(
      {
        provider: "inter",
        eventId,
        eventType: "BANKING_WEBHOOK",
        payload: safeJson(rawBody),
      },
      async () => {
        if (!transferIds.length) return "ignored";
        // Settle each referenced transfer by read-back — it may be a reimbursement
        // OR an ad-hoc transfer. Unknown ids (not ours) are skipped.
        const results = await Promise.all(
          transferIds.flatMap((id) => [
            container.reimbursements.reconcileTransfer(id),
            container.transfers.reconcileByExternalId(id),
          ]),
        );
        return results.some(Boolean) ? "processed" : "ignored";
      },
    );

    const status = outcome === "failed" ? 500 : 200;
    return NextResponse.json({ received: true, outcome }, { status });
  } catch (error) {
    return toErrorResponse(error);
  }
}

function safeJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return { raw };
  }
}
