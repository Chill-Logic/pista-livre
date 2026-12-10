import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { toErrorResponse } from "@/lib/http";

/**
 * Clicksign e-signature webhook. HMAC verification lives in the provider
 * adapter; here we ingest idempotently and hand it to the signature request.
 */
export async function POST(req: Request) {
  const rawBody = await req.text();
  const headers = Object.fromEntries(req.headers);

  try {
    const event = await container.signatureProvider.parseWebhook(rawBody, headers);

    const outcome = await container.webhooks.ingest(
      {
        provider: "clicksign",
        eventId: event.eventId,
        eventType: event.eventType,
        payload: JSON.parse(rawBody),
      },
      async () => {
        // The signature REQUEST is the source of truth: it closes itself and
        // marks the Document (and the contract) signed by our own ids.
        await container.signatureRequests.applyWebhook(event);
      },
    );

    const status = outcome === "failed" ? 500 : 200;
    return NextResponse.json({ received: true, outcome }, { status });
  } catch (error) {
    return toErrorResponse(error);
  }
}
