import { createHmac, timingSafeEqual } from "node:crypto";
import { UnauthorizedError, ValidationError } from "@/core/shared/errors";
import type {
  SendForSignatureInput,
  SendForSignatureResult,
  SignatureProvider,
  SignatureWebhookEvent,
} from "@/core/ports/signature-provider.port";

interface ClicksignConfig {
  apiUrl: string;
  apiToken: string;
  webhookSecret: string;
}

// Clicksign event names that mean the document is fully signed/closed.
const SIGNED_EVENTS = new Set(["auto_close", "document_closed", "sign"]);

/** Clicksign e-signature adapter. Encapsulates upload + HMAC webhook verification. */
export class ClicksignProvider implements SignatureProvider {
  // Config resolved lazily (DB Integration with env fallback), not at construction.
  constructor(private readonly getConfig: () => Promise<ClicksignConfig>) {}

  async send(input: SendForSignatureInput): Promise<SendForSignatureResult> {
    const uploaded = await this.request<{ document: { key: string } }>(
      "/api/v1/documents",
      {
        document: {
          path: `/${input.documentName}.pdf`,
          content_base64: `data:application/pdf;base64,${input.pdf.toString("base64")}`,
        },
      },
    );

    const documentKey = uploaded.document.key;

    for (const signer of input.signers) {
      const created = await this.request<{ signer: { key: string } }>(
        "/api/v1/signers",
        { signer: { email: signer.email, name: signer.name, auths: ["email"] } },
      );
      await this.request("/api/v1/lists", {
        list: { document_key: documentKey, signer_key: created.signer.key },
      });
    }

    const { apiUrl } = await this.getConfig();
    return {
      externalId: documentKey,
      signUrl: `${apiUrl}/sign/${documentKey}`,
    };
  }

  async parseWebhook(
    rawBody: string,
    headers: Record<string, string | undefined>,
  ): Promise<SignatureWebhookEvent> {
    const { webhookSecret } = await this.getConfig();
    this.verifySignature(rawBody, headers["content-hmac"], webhookSecret);

    let body: {
      event: { name: string; data?: Record<string, unknown> };
      document?: { key: string };
    };
    try {
      body = JSON.parse(rawBody);
    } catch {
      throw new ValidationError("Malformed Clicksign webhook body");
    }

    const documentKey = body.document?.key;
    if (!documentKey) {
      throw new ValidationError("Clicksign webhook missing document key");
    }

    return {
      eventId: `${body.event.name}:${documentKey}`,
      eventType: body.event.name,
      externalDocumentId: documentKey,
      signed: SIGNED_EVENTS.has(body.event.name),
    };
  }

  private verifySignature(
    rawBody: string,
    header: string | undefined,
    webhookSecret: string,
  ): void {
    if (!webhookSecret) {
      throw new UnauthorizedError("Clicksign webhook secret not configured");
    }
    if (!header) {
      throw new UnauthorizedError("Missing Clicksign HMAC header");
    }

    const expected = `sha256=${createHmac("sha256", webhookSecret)
      .update(rawBody)
      .digest("hex")}`;

    const a = Buffer.from(header);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new UnauthorizedError("Invalid Clicksign HMAC signature");
    }
  }

  private async request<T>(path: string, payload: unknown): Promise<T> {
    const config = await this.getConfig();
    const url = `${config.apiUrl}${path}?access_token=${config.apiToken}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new ValidationError(
        `Clicksign request to ${path} failed (${res.status}): ${detail}`,
      );
    }
    return (await res.json()) as T;
  }
}
