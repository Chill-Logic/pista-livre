import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { toErrorResponse } from "@/lib/http";

/**
 * Clicksign e-signature webhook. HMAC verification lives in the provider
 * adapter; here we ingest idempotently and mark the document signed.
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
        if (event.signed) {
          await container.documents.markSignedByProviderId(
            "clicksign",
            event.externalDocumentId,
            new Date(),
          );
        }
      },
    );

    const status = outcome === "failed" ? 500 : 200;
    return NextResponse.json({ received: true, outcome }, { status });
  } catch (error) {
    return toErrorResponse(error);
  }
}
