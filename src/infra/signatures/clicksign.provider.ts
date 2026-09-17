import { createHmac, timingSafeEqual } from "node:crypto";
import { UnauthorizedError, ValidationError } from "@/core/shared/errors";
import type {
  ListEnvelopesInput,
  ListEnvelopesResult,
  SendForSignatureInput,
  SendForSignatureResult,
  SignatureOutcome,
  SignatureProvider,
  SignatureReadPort,
  SignatureSigner,
  SignatureWebhookEvent,
} from "@/core/ports/signature-provider.port";

interface ClicksignConfig {
  apiUrl: string;
  apiToken: string;
  webhookSecret: string;
}

// Eventos que fecham o documento (assinado por todos) e os que o encerram sem
// assinatura. Nomes são os mesmos da v1 — o webhook da v3 manteve o formato
// `{ event: { name }, document: {...} }`.
const SIGNED_EVENTS = new Set(["auto_close", "document_closed", "close"]);
const REFUSED_EVENTS = new Set(["refusal"]);
const CANCELED_EVENTS = new Set(["cancel", "deadline"]);

// JSON:API — a v3 exige este content-type nas duas pontas.
const JSON_API = "application/vnd.api+json";

interface JsonApiResource {
  id: string;
  attributes?: Record<string, unknown>;
}

/**
 * Clicksign e-signature adapter — **API v3 (Envelope)**.
 *
 * O envio é uma sequência de 5 chamadas: cria o envelope, sobe o PDF, cria cada
 * signatário, cria os requisitos (qualificação + autenticação) que amarram
 * signatário↔documento, e por fim ATIVA o envelope (`status: running`), que é o
 * que dispara os convites.
 *
 * Duas notas que valem pra quem for mexer:
 * - a v3 NÃO expõe URL de assinatura (só o widget embedded, pago), então
 *   `signUrl` volta undefined e a entrega fica com o provedor;
 * - o webhook fala do DOCUMENTO (`document.key`), não do envelope — por isso
 *   mandamos `metadata` no upload, que volta no evento e carrega o contractId.
 */
export class ClicksignProvider implements SignatureProvider, SignatureReadPort {
  // Config resolved lazily (DB Integration with env fallback), not at construction.
  constructor(private readonly getConfig: () => Promise<ClicksignConfig>) {}

  async send(input: SendForSignatureInput): Promise<SendForSignatureResult> {
    if (!input.signers.length) {
      throw new ValidationError("Informe ao menos um signatário");
    }

    const envelope = await this.request<JsonApiResource>(
      "POST",
      "/api/v3/envelopes",
      {
        data: {
          type: "envelopes",
          attributes: {
            name: input.documentName,
            ...(input.message ? { default_message: input.message } : {}),
          },
        },
      },
    );
    const envelopeId = envelope.id;

    const document = await this.request<JsonApiResource>(
      "POST",
      `/api/v3/envelopes/${envelopeId}/documents`,
      {
        data: {
          type: "documents",
          attributes: {
            filename: `${input.documentName}.pdf`,
            content_base64: input.pdf.toString("base64"),
            ...(input.metadata ? { metadata: input.metadata } : {}),
          },
        },
      },
    );
    const documentId = document.id;

    for (const signer of input.signers) {
      const created = await this.request<JsonApiResource>(
        "POST",
        `/api/v3/envelopes/${envelopeId}/signers`,
        { data: { type: "signers", attributes: signerAttributes(signer) } },
      );

      // Dois requisitos por signatário: o que ele faz (qualificação) e como
      // ele é autenticado. Sem os dois o envelope não ativa.
      await this.request("POST", `/api/v3/envelopes/${envelopeId}/requirements`, {
        data: {
          type: "requirements",
          attributes: { action: "agree", role: signer.role },
          relationships: relationships(documentId, created.id),
        },
      });
      await this.request("POST", `/api/v3/envelopes/${envelopeId}/requirements`, {
        data: {
          type: "requirements",
          attributes: { action: "provide_evidence", auth: authFor(signer) },
          relationships: relationships(documentId, created.id),
        },
      });
    }

    // Ativa: é este PATCH que manda os convites.
    await this.request("PATCH", `/api/v3/envelopes/${envelopeId}`, {
      data: {
        id: envelopeId,
        type: "envelopes",
        attributes: { status: "running" },
      },
    });

    return { externalId: envelopeId };
  }

  async notifySigner(envelopeId: string, signerId: string): Promise<void> {
    await this.request(
      "POST",
      `/api/v3/envelopes/${envelopeId}/signers/${signerId}/notifications`,
      { data: { type: "notifications", attributes: {} } },
    );
  }

  async listEnvelopes(input: ListEnvelopesInput): Promise<ListEnvelopesResult> {
    const page = input.page ?? 1;
    const size = input.pageSize ?? 20;
    const params = new URLSearchParams({
      "page[number]": String(page),
      "page[size]": String(size),
    });
    if (input.status) params.set("filter[status]", input.status);
    if (input.name) params.set("filter[name]", input.name);

    const body = await this.request<
      JsonApiResource[],
      { meta?: { record_count?: number } }
    >("GET", `/api/v3/envelopes?${params.toString()}`);

    const items = (body.data ?? []).map((row) => ({
      externalId: row.id,
      name: String(row.attributes?.name ?? "(sem nome)"),
      status: String(row.attributes?.status ?? ""),
      createdAt: parseDate(row.attributes?.created),
    }));
    const total = body.meta?.record_count ?? 0;
    return { items, hasMore: page * size < total };
  }

  async listSigners(
    envelopeId: string,
  ): Promise<{ id: string; name: string; email: string | null }[]> {
    const body = await this.request<JsonApiResource[]>(
      "GET",
      `/api/v3/envelopes/${envelopeId}/signers`,
    );
    return (body.data ?? []).map((row) => ({
      id: row.id,
      name: String(row.attributes?.name ?? ""),
      email: row.attributes?.email ? String(row.attributes.email) : null,
    }));
  }

  async parseWebhook(
    rawBody: string,
    headers: Record<string, string | undefined>,
  ): Promise<SignatureWebhookEvent> {
    const { webhookSecret } = await this.getConfig();
    this.verifySignature(rawBody, headers["content-hmac"], webhookSecret);

    let body: {
      event?: { name?: string };
      document?: { key?: string; metadata?: Record<string, unknown> };
    };
    try {
      body = JSON.parse(rawBody);
    } catch {
      throw new ValidationError("Malformed Clicksign webhook body");
    }

    const name = body.event?.name;
    if (!name) {
      throw new ValidationError("Clicksign webhook missing event name");
    }
    const documentKey = body.document?.key;
    if (!documentKey) {
      throw new ValidationError("Clicksign webhook missing document key");
    }

    return {
      eventId: `${name}:${documentKey}`,
      eventType: name,
      externalDocumentId: documentKey,
      signed: SIGNED_EVENTS.has(name),
      outcome: outcomeOf(name),
      metadata: body.document?.metadata ?? {},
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

  /**
   * Uma chamada JSON:API. `T` é o formato de `data` (recurso ou lista); `M`
   * são chaves extras do envelope de resposta (ex.: `meta` na paginação).
   */
  private async request<T, M = Record<string, never>>(
    method: "GET" | "POST" | "PATCH",
    path: string,
    payload?: unknown,
  ): Promise<{ data: T } & M> {
    const config = await this.getConfig();
    const res = await fetch(`${config.apiUrl}${path}`, {
      method,
      headers: {
        // A v3 autentica pelo header Authorization com o token cru (sem Bearer).
        Authorization: config.apiToken,
        "Content-Type": JSON_API,
        Accept: JSON_API,
      },
      body: payload ? JSON.stringify(payload) : undefined,
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new ValidationError(
        `Clicksign request to ${path} failed (${res.status}): ${detail}`,
      );
    }
    // 204 (sem corpo) acontece em notificação/ativação.
    const text = await res.text();
    if (!text) return { data: undefined as T } as { data: T } & M;
    return JSON.parse(text) as { data: T } & M;
  }
}

/** `group` é a ordem de assinatura na Clicksign (1 = primeiro a ser convidado). */
function signerAttributes(signer: SignatureSigner): Record<string, unknown> {
  const digits = (signer.documentation ?? "").replace(/\D/g, "");
  const phone = (signer.phone ?? "").replace(/\D/g, "");
  return {
    name: signer.name,
    email: signer.email,
    ...(digits.length === 11 ? { documentation: formatCpf(digits) } : {}),
    ...(phone ? { phone_number: phone } : {}),
    group: signer.order,
    refusable: true,
    communicate_events: {
      signature_request: signer.notify,
      // Lembrete e aviso de conclusão seguem por e-mail: são gratuitos e o
      // WhatsApp costuma ser tarifado por mensagem.
      signature_reminder: signer.notify === "none" ? "none" : "email",
      document_signed: "email",
    },
  };
}

function relationships(documentId: string, signerId: string) {
  return {
    document: { data: { type: "documents", id: documentId } },
    signer: { data: { type: "signers", id: signerId } },
  };
}

/**
 * Método de autenticação do signatário. E-mail é o padrão (gratuito); quando o
 * convite vai por WhatsApp/SMS, autenticar pelo mesmo canal evita pedir ao
 * signatário um e-mail que ele talvez nem tenha aberto.
 */
function authFor(signer: SignatureSigner): string {
  if (signer.notify === "whatsapp") return "whatsapp";
  if (signer.notify === "sms") return "sms";
  return "email";
}

function outcomeOf(eventName: string): SignatureOutcome {
  if (SIGNED_EVENTS.has(eventName)) return "signed";
  if (REFUSED_EVENTS.has(eventName)) return "refused";
  if (CANCELED_EVENTS.has(eventName)) return "canceled";
  return "other";
}

function formatCpf(digits: string): string {
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
}

function parseDate(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}
