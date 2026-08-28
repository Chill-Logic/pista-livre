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
    const event = container.paymentGateway.parseWebhook(rawBody, headers);

    const outcome = await container.webhooks.ingest(
      {
        provider: "asaas",
        eventId: event.eventId,
        eventType: event.eventType,
        payload: JSON.parse(rawBody),
      },
      () => container.payments.syncFromWebhook("asaas", event),
    );

    // Non-2xx makes Asaas retry, which is what we want for a failed handler.
    const status = outcome === "failed" ? 500 : 200;
    return NextResponse.json({ received: true, outcome }, { status });
  } catch (error) {
    return toErrorResponse(error);
  }
}
