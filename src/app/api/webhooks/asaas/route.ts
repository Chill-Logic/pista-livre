import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { toErrorResponse } from "@/lib/http";

/**
 * Asaas payment webhook. Authenticity is verified inside the gateway adapter;
 * idempotency + auditing is handled by the WebhookService. This handler only
 * wires the two together.
 */
export async function POST(req: Request) {
  const rawBody = await req.text();
  const headers = Object.fromEntries(req.headers);

  try {
    const parsed = await container.paymentGateway.parseWebhook(rawBody, headers);

    const outcome = await container.webhooks.ingest(
      {
        provider: "asaas",
        eventId: parsed.event.eventId,
        eventType: parsed.event.eventType,
        payload: JSON.parse(rawBody),
      },
      async () => {
        // Payment events drive charge state; transfer events settle
        // reimbursements (pix out); invoice events refresh the NF lists (status
        // stays read-through). Anything else is acknowledged as ignored so Asaas
        // never pauses its delivery queue over an event we don't handle yet.
        if (parsed.kind === "payment") {
          await container.payments.syncFromWebhook("asaas", parsed.event);
          return "processed";
        }
        if (parsed.kind === "transfer") {
          // Every pix-out of ours is a Transfer; when it pays a reimbursement it
          // settles both. Both ignore an unknown id, so calling the two is safe
          // (and the Transfer confirms by read-back, not from the payload).
          await container.transfers.reconcileByExternalId(
            parsed.event.externalTransferId,
          );
          await container.reimbursements.syncFromTransferWebhook(parsed.event);
          return "processed";
        }
        if (parsed.kind === "invoice") {
          await container.billing.syncFromInvoiceWebhook(parsed.event);
          return "processed";
        }
        return "ignored";
      },
    );

    // Non-2xx makes Asaas retry (and eventually pause the queue), so only a
    // genuinely failed handler returns 500 — ignored/duplicate still ACK 200.
    const status = outcome === "failed" ? 500 : 200;
    return NextResponse.json({ received: true, outcome }, { status });
  } catch (error) {
    return toErrorResponse(error);
  }
}
