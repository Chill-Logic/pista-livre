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
  RemoteEnvelope,
} from "@/core/ports/signature-provider.port";

interface ClicksignConfig {
  apiUrl: string;
  apiToken: string;
  webhookSecret: string;
}

// Classificação dos eventos do provedor. O webhook da v3 manteve o formato da
// v1 (`{ event: { name }, document: {...} }`) e os mesmos nomes.
//
// `close` (manual) e `auto_close` (após a última assinatura) finalizam;
// `document_closed` é o "pronto para download".
const SIGNED_EVENTS = new Set(["auto_close", "document_closed", "close"]);
const REFUSED_EVENTS = new Set(["refusal"]);
// `cancel` é SÓ o cancelamento manual.
const CANCELED_EVENTS = new Set(["cancel"]);
// `deadline` é ambíguo por definição do provedor: finaliza se houver ao menos
// uma assinatura, senão cancela. Vai como `expired` e o domínio desempata.
const EXPIRED_EVENTS = new Set(["deadline"]);

// Tudo o mais cai em `other` e é ACK-and-ignore de propósito — inclui os
// informativos (`upload`, `add_signer`, `remove_signer`, `signature_started`,
// `custom`, `update_*`), o fluxo de Aceite via WhatsApp (`acceptance_term_*`) e
// as recusas de AUTENTICAÇÃO de um signatário (`liveness_refused`,
// `facematch_refused`, `biometric_refused`, `identity_biometrics_refused`,
// `documentscopy_refused`, `ocr_refused`, `registro_civil_refused`,
// `attempts_by_*_exceeded`). Essas últimas travam UM signatário, não recusam o
// documento — o envelope segue vivo, então mexer no status do pedido seria
// errado. Surfacing disso é melhoria futura.

// JSON:API — a v3 exige este content-type nas duas pontas.
const JSON_API = "application/vnd.api+json";

/** One entry of the JSON:API `errors` array (developers.clicksign.com/docs/mensagens-de-erro). */
interface ClicksignApiErrorEntry {
  code?: string;
  status?: string;
  title?: string;
  detail?: string;
}

/**
 * A non-2xx answer from the provider, keeping the HTTP status and the parsed
 * `errors` so callers decide on structure, not on the message text. Still a
 * ValidationError (422 to the operator), exactly as before.
 */
export class ClicksignApiError extends ValidationError {
  constructor(
    readonly status: number,
    readonly apiErrors: ClicksignApiErrorEntry[],
    message: string,
  ) {
    super(message);
  }
}

interface JsonApiResource {
  id: string;
  attributes?: Record<string, unknown>;
}

/**
 * Corpo JSON:API. O recurso vem SEMPRE dentro de `data` — ler `.id` direto da
 * resposta devolve undefined (e foi exatamente o bug que derrubou o primeiro
 * envio real). Tipado sem index signature de propósito: a versão anterior usava
 * `Record<string, never>`, cujo index signature deixava `resposta.id` compilar.
 */
interface JsonApiBody<T> {
  data: T;
  meta?: { record_count?: number };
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

    // An earlier attempt died half-way and left an envelope: look at it
    // BEFORE creating another one (never two envelopes for one request).
    if (input.existingEnvelopeId) {
      const recovered = await this.resumeEnvelope(input.existingEnvelopeId, input);
      if (recovered) return recovered;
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
            ...(input.deadlineAt
              ? { deadline_at: input.deadlineAt.toISOString() }
              : {}),
            // `remind_interval` é a FREQUÊNCIA do lembrete, em dias, e só
            // aceita valores de uma lista fechada (4 volta 422). Quem valida é
            // o domínio; aqui só repassamos.
            ...(input.remindInterval
              ? { remind_interval: input.remindInterval }
              : {}),
            ...(input.autoClose !== undefined
              ? { auto_close: input.autoClose }
              : {}),
          },
        },
      },
    );
    const envelopeId = envelope.data.id;
    // Persisted right away: if anything below fails, the retry finds it.
    await input.onEnvelopeCreated?.(envelopeId);

    const document = await this.request<JsonApiResource>(
      "POST",
      `/api/v3/envelopes/${envelopeId}/documents`,
      {
        data: {
          type: "documents",
          attributes: {
            filename: `${input.documentName}.pdf`,
            // Data URI COMPLETO. A doc afirma que é "base64, não data URI",
            // mas a API rejeita base64 puro com 400 ("O valor deve ser um Data
            // URI completo") — confirmado contra o sandbox em 2026-09-18.
            content_base64: `data:application/pdf;base64,${input.pdf.toString("base64")}`,
            ...(input.metadata ? { metadata: input.metadata } : {}),
          },
        },
      },
    );
    const documentId = document.data.id;
    // Os outros documentos do mesmo envelope: cada signatário assina todos.
    const documentIds = [documentId];
    for (const extra of input.attachments ?? []) {
      const created = await this.request<JsonApiResource>(
        "POST",
        `/api/v3/envelopes/${envelopeId}/documents`,
        {
          data: {
            type: "documents",
            attributes: {
              filename: `${extra.name}.pdf`,
              content_base64: `data:application/pdf;base64,${extra.pdf.toString("base64")}`,
              ...(input.metadata ? { metadata: input.metadata } : {}),
            },
          },
        },
      );
      documentIds.push(created.data.id);
    }

    const signerExternalIds: string[] = [];
    for (const signer of input.signers) {
      const created = await this.request<JsonApiResource>(
        "POST",
        `/api/v3/envelopes/${envelopeId}/signers`,
        { data: { type: "signers", attributes: signerAttributes(signer) } },
      );
      signerExternalIds.push(created.data.id);

      // Dois requisitos por signatário EM CADA documento: o que ele faz
      // (qualificação) e como é autenticado. Sem os dois o envelope não ativa.
      for (const docId of documentIds) {
        await this.request("POST", `/api/v3/envelopes/${envelopeId}/requirements`, {
          data: {
            type: "requirements",
            attributes: { action: "agree", role: signer.role },
            relationships: relationships(docId, created.data.id),
          },
        });
        await this.request("POST", `/api/v3/envelopes/${envelopeId}/requirements`, {
          data: {
            type: "requirements",
            attributes: { action: "provide_evidence", auth: authFor(signer) },
            relationships: relationships(docId, created.data.id),
          },
        });
      }
    }

    // Ativa o envelope. ATENÇÃO: ativar NÃO dispara os convites — o
    // `communicate_events` do signatário só diz POR QUAL CANAL notificar
    // quando houver notificação. Sem o passo abaixo o envelope fica `running`
    // e ninguém recebe nada (verificado no sandbox em 2026-09-18: o e-mail só
    // saiu quando um humano clicou em "enviar lembrete" no painel).
    await this.request("PATCH", `/api/v3/envelopes/${envelopeId}`, {
      data: {
        id: envelopeId,
        type: "envelopes",
        attributes: { status: "running" },
      },
    });

    await this.notifyFirstGroup(envelopeId, input.signers, signerExternalIds);

    return { externalId: envelopeId, documentExternalId: documentId, signerExternalIds };
  }

  /**
   * Convida SÓ o primeiro grupo da ordem de assinatura, e só quem pediu para
   * ser avisado. Notificar todos de uma vez furaria a ordem (o grupo 2 seria
   * chamado antes de o grupo 1 assinar), e notificar quem está em `none`
   * quebraria a promessa da tela.
   */
  private async notifyFirstGroup(
    envelopeId: string,
    signers: SignatureSigner[],
    signerExternalIds: string[],
  ): Promise<void> {
    const firstGroup = Math.min(...signers.map((s) => s.order));
    await Promise.all(
      signers.map((signer, index) =>
        signer.order === firstGroup && signer.notify !== "none"
          ? this.notifySigner(envelopeId, signerExternalIds[index])
          : Promise.resolve(),
      ),
    );
  }

  /**
   * Decides what to do with the envelope a previous, interrupted attempt left:
   * - gone (404) → null: create a new one;
   * - `draft` (died before activation, possibly with half the documents or
   *   signers) → delete it and return null: rebuilding is safer than patching
   *   an unknown partial state, and nobody was invited yet;
   * - `running` (activated — it died at the invitations or when we recorded
   *   the result) → recover its ids and NEVER create a second envelope. The
   *   first group is invited again: a repeated invite e-mail is harmless, a
   *   missing one is a silent failure;
   * - anything else (closed/canceled) → a clear error for the operator.
   */
  private async resumeEnvelope(
    envelopeId: string,
    input: SendForSignatureInput,
  ): Promise<SendForSignatureResult | null> {
    let envelope: RemoteEnvelope | null;
    try {
      envelope = await this.getEnvelope(envelopeId);
    } catch (error) {
      if (error instanceof ClicksignApiError && error.status === 404) return null;
      throw error;
    }
    if (!envelope) return null;

    if (envelope.status === "draft") {
      await this.request("DELETE", `/api/v3/envelopes/${envelopeId}`);
      return null;
    }
    if (envelope.status !== "running") {
      throw new ValidationError(
        `O envelope criado numa tentativa anterior está "${envelope.status}" no Clicksign. Confira no painel do Clicksign; se ele não vale mais, cancele este pedido e crie outro.`,
      );
    }

    const [documents, remoteSigners] = await Promise.all([
      this.listDocuments(envelopeId),
      this.listSigners(envelopeId),
    ]);
    const main =
      documents.find((d) => d.filename === `${input.documentName}.pdf`) ??
      documents[0];
    const signerExternalIds = input.signers.map((signer) => {
      const email = signer.email.trim().toLowerCase();
      return remoteSigners.find((r) => r.email?.trim().toLowerCase() === email)?.id;
    });
    if (!main || signerExternalIds.some((id) => !id)) {
      throw new ValidationError(
        "O envelope de uma tentativa anterior já está em andamento no Clicksign, mas não confere com este pedido (documento ou signatários diferentes). Confira no painel do Clicksign antes de enviar de novo.",
      );
    }
    const ids = signerExternalIds as string[];
    await this.notifyFirstGroup(envelopeId, input.signers, ids);
    return { externalId: envelopeId, documentExternalId: main.id, signerExternalIds: ids };
  }

  async notifySigner(envelopeId: string, signerId: string): Promise<void> {
    await this.request(
      "POST",
      `/api/v3/envelopes/${envelopeId}/signers/${signerId}/notifications`,
      { data: { type: "notifications", attributes: {} } },
    );
  }

  /**
   * Encerra o envelope — só dá para envelope em RASCUNHO.
   *
   * Dois becos sem saída verificados no sandbox (2026-09-18): `PATCH status`
   * não cancela (400, "status deve estar em: draft, running") e o DELETE recusa
   * envelope ativo (403, "envelope não está com status draft"). A v3 simplesmente
   * NÃO tem endpoint para cancelar envelope em andamento — isso só pelo painel.
   * Devolvemos `removed: false` em vez de estourar, para o domínio orientar o
   * operador.
   */
  async cancelEnvelope(envelopeId: string): Promise<{ removed: boolean }> {
    try {
      await this.request("DELETE", `/api/v3/envelopes/${envelopeId}`);
      return { removed: true };
    } catch (error) {
      if (isNotDraftRefusal(error)) return { removed: false };
      throw error;
    }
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

    const body = await this.request<JsonApiResource[]>(
      "GET",
      `/api/v3/envelopes?${params.toString()}`,
    );

    const items = (body.data ?? []).map((row) => ({
      externalId: row.id,
      name: String(row.attributes?.name ?? "(sem nome)"),
      status: String(row.attributes?.status ?? ""),
      createdAt: parseDate(row.attributes?.created),
    }));
    const total = body.meta?.record_count ?? 0;
    return { items, hasMore: page * size < total };
  }

  async getEnvelope(externalId: string): Promise<RemoteEnvelope | null> {
    const body = await this.request<JsonApiResource | null>(
      "GET",
      `/api/v3/envelopes/${externalId}`,
    );
    if (!body.data) return null;
    return {
      externalId: body.data.id,
      name: String(body.data.attributes?.name ?? "(sem nome)"),
      status: String(body.data.attributes?.status ?? ""),
      createdAt: parseDate(body.data.attributes?.created),
    };
  }

  async listDocuments(
    envelopeId: string,
  ): Promise<{ id: string; filename: string; status: string }[]> {
    const body = await this.request<JsonApiResource[]>(
      "GET",
      `/api/v3/envelopes/${envelopeId}/documents`,
    );
    return (body.data ?? []).map((row) => ({
      id: row.id,
      filename: String(row.attributes?.filename ?? "(sem nome)"),
      status: String(row.attributes?.status ?? ""),
    }));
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
      // `sign`/`refusal` trazem o signatário em event.data.signer.key.
      event?: { name?: string; data?: { signer?: { key?: string } } };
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
      // Inclui o signatário: dois `sign` do MESMO documento são eventos
      // distintos (um por signatário) e a idempotência não pode fundi-los.
      eventId: [name, documentKey, body.event?.data?.signer?.key]
        .filter(Boolean)
        .join(":"),
      eventType: name,
      externalDocumentId: documentKey,
      signerExternalId: body.event?.data?.signer?.key ?? null,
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
  private async request<T>(
    method: "GET" | "POST" | "PATCH" | "DELETE",
    path: string,
    payload?: unknown,
  ): Promise<JsonApiBody<T>> {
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
      const body = await res.text().catch(() => "");
      // A mensagem chega ao operador na tela ("Testar conexão", erro de envio),
      // então extraímos o `detail` do erro JSON:API em vez de despejar o JSON
      // cru com a URL codificada.
      throw new ClicksignApiError(
        res.status,
        parseApiErrors(body),
        `Clicksign (${res.status}): ${explainError(body)}`,
      );
    }
    // 204 (sem corpo) acontece em notificação/ativação.
    const text = await res.text();
    if (!text) return { data: undefined as T };
    return JSON.parse(text) as JsonApiBody<T>;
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
 * Método de autenticação do signatário — vem da escolha do operador, NÃO do
 * canal do convite. Derivar do `notify` fazia a tela mentir: ela mostrava
 * "autentica por E-mail" e o adapter mandava `whatsapp`.
 */
function authFor(signer: SignatureSigner): string {
  return signer.auth;
}

function outcomeOf(eventName: string): SignatureOutcome {
  if (SIGNED_EVENTS.has(eventName)) return "signed";
  if (REFUSED_EVENTS.has(eventName)) return "refused";
  if (CANCELED_EVENTS.has(eventName)) return "canceled";
  if (EXPIRED_EVENTS.has(eventName)) return "expired";
  return "other";
}

function formatCpf(digits: string): string {
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
}

function parseApiErrors(body: string): ClicksignApiErrorEntry[] {
  try {
    const parsed = JSON.parse(body) as { errors?: ClicksignApiErrorEntry[] };
    return Array.isArray(parsed.errors) ? parsed.errors : [];
  } catch {
    return [];
  }
}

/**
 * "This envelope is no longer a draft, so it can't be deleted" (verified in
 * the sandbox, 2026-09-18: 403, detail "envelope não está com status draft").
 *
 * Why the text is still read: the API's machine-readable `code` is generic
 * (`forbidden`/`bad_request`… — developers.clicksign.com/docs/mensagens-de-erro)
 * and 403 ALSO means "the token lacks permission". Status alone would turn a
 * credentials problem into "cancel it in the panel"; so it must be a 403 AND
 * the provider's own detail/title must name the draft status. Anything else
 * still throws.
 */
export function isNotDraftRefusal(error: unknown): boolean {
  if (!(error instanceof ClicksignApiError) || error.status !== 403) return false;
  return error.apiErrors.some((e) =>
    /draft/i.test(`${e.detail ?? ""} ${e.title ?? ""}`),
  );
}

/** Mensagem legível a partir do corpo de erro JSON:API do provedor. */
function explainError(body: string): string {
  try {
    const parsed = JSON.parse(body) as {
      errors?: { title?: string; detail?: string }[];
    };
    const messages = (parsed.errors ?? [])
      .map((e) => e.detail?.trim() || e.title?.trim())
      .filter(Boolean);
    if (messages.length) return messages.join(" · ");
  } catch {
    // corpo não-JSON (ex.: página de erro HTML) — cai no texto cru abaixo
  }
  const flat = body.replace(/\s+/g, " ").trim();
  // Página de erro HTML (o provedor devolve isso em rota inexistente): mostrar
  // o markup não ajuda ninguém.
  if (/^<|<!doctype/i.test(flat)) return "resposta inesperada do provedor";
  return flat.slice(0, 200) || "sem detalhe na resposta";
}

function parseDate(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}
