import { request as nodeHttpsRequest } from "node:https";
import { createHash, randomUUID } from "node:crypto";
import { URL } from "node:url";
import { ProviderError, ValidationError } from "@/core/shared/errors";
import {
  toBankTransaction,
  type RawInterTransaction,
} from "./inter-statement";
import type {
  BankConnectionInfo,
  BankProvider,
} from "@/core/ports/bank-provider.port";
import type {
  TransferGateway,
  TransferStatusReader,
} from "@/core/ports/transfer-gateway.port";
import type {
  BankReadPort,
  BankTransaction,
} from "@/core/ports/bank-read.port";
import type {
  CreateTransferInput,
  TransferPixKeyType,
} from "@/core/ports/payment-gateway.port";

export interface InterConfig {
  baseUrl: string;
  clientId: string;
  clientSecret: string;
  /** Space-separated OAuth scopes (must match what the IB app has enabled). */
  scopes: string;
  /** PEM certificate (mTLS). */
  certificate: string;
  /** PEM private key (mTLS). */
  privateKey: string;
  /** x-conta-corrente — only for accounts with more than one current account. */
  contaCorrente?: string;
  /** Receiving pix key (for the pix-received webhook, Pix API). */
  pixReceivingKey?: string;
}

interface InterTokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  scope: string;
}

interface CachedToken {
  fingerprint: string;
  accessToken: string;
  scope: string;
  tokenType: string;
  expiresIn: number;
  /** Epoch ms when this token stops being usable (with a safety skew). */
  expiresAt: number;
}

/** Refresh a bit before the real expiry so an in-flight call never uses a dead token. */
const EXPIRY_SKEW_MS = 60_000;

/** Paginação do extrato completo (0-based). O teto evita que um período
 *  absurdo vire uma consulta sem fim. */
const DETAILED_STATEMENT_PAGE_SIZE = 100;
const DETAILED_STATEMENT_MAX_PAGES = 50;

/** Some stores/env vars keep PEMs with escaped "\n" — turn those into real newlines. */
function normalizePem(value: string): string {
  const v = value.trim();
  if (v.includes("\n")) return v;
  return v.replace(/\\n/g, "\n");
}

/**
 * Banco Inter (CDPJ) provider. Authenticates with **mTLS** (client certificate +
 * key on the TLS connection) plus **OAuth client_credentials**. Node's global
 * `fetch` can't attach a client cert without pulling in undici's Agent, so the
 * token call goes through the built-in `https` module (native cert/key support,
 * zero new deps).
 *
 * The token lives ~1h and the token endpoint is rate-limited (5 req/min), so we
 * cache it in-instance (the container memoizes this adapter across the process)
 * and only re-issue when it's near expiry or the config changed.
 */
export class InterBankProvider
  implements BankProvider, TransferGateway, TransferStatusReader, BankReadPort
{
  // Config resolves lazily (per call) from the DB Integration with env fallback.
  constructor(private readonly getConfig: () => Promise<InterConfig>) {}

  private cache: CachedToken | null = null;

  /** True when the mTLS + OAuth config is complete (so we can route pix here). */
  async isConfigured(): Promise<boolean> {
    const c = await this.getConfig();
    return Boolean(
      c.baseUrl &&
        c.clientId &&
        c.clientSecret &&
        c.scopes &&
        c.certificate &&
        c.privateKey,
    );
  }

  /**
   * Pix-out (reimbursement payout) via the Inter Banking API. Sends to a pix key
   * (`destinatario.tipo = "CHAVE"`), idempotent via `x-id-idempotente`. Returns
   * the Inter `codigoSolicitacao` as the transfer id and its `tipoRetorno` as the
   * status (mapped to our reimbursement status by the domain). Requires the
   * `pagamento-pix.write` scope. Pix at the Inter is free (vs. Asaas's fee).
   */
  async createTransfer(
    input: CreateTransferInput,
  ): Promise<{ id: string; status: string }> {
    const config = await this.requireConfig();
    const res = await this.authedRequest(config, {
      method: "POST",
      path: "/banking/v2/pix",
      // Inter validates x-id-idempotente as a UUID; our reimbursement id is a
      // cuid, so derive a stable UUID from it (retries stay idempotent).
      idempotencyKey: input.idempotencyKey
        ? deterministicUuid(input.idempotencyKey)
        : randomUUID(),
      body: {
        valor: Number(input.value.toFixed(2)),
        descricao: (input.description ?? "").slice(0, 140) || undefined,
        destinatario: {
          tipo: "CHAVE",
          chave: formatPixKey(input.pixKeyType, input.pixKey),
        },
      },
    });

    if (res.status < 200 || res.status >= 300) {
      // Surface the raw Inter body server-side (its validation messages are
      // generic; the raw payload often names the offending field).
      console.error("[inter] pix rejeitado", res.status, res.body);
      const message = parseInterError(res.body);
      if (res.status === 401 || res.status === 403) {
        // 502, never 401: a 401 from OUR API means "your session ended" and
        // logs the person out of the webapp.
        throw new ProviderError(
          message ?? `Inter recusou o pix (${res.status}).`,
        );
      }
      throw new ValidationError(
        message ?? `Falha ao enviar o pix pelo Inter (${res.status}).`,
      );
    }

    let parsed: { codigoSolicitacao?: string; tipoRetorno?: string };
    try {
      parsed = JSON.parse(res.body);
    } catch {
      throw new ValidationError("Resposta do pix do Inter em formato inesperado.");
    }
    if (!parsed.codigoSolicitacao) {
      throw new ValidationError("Inter não retornou o código da solicitação de pix.");
    }
    return { id: parsed.codigoSolicitacao, status: parsed.tipoRetorno ?? "PROCESSADO" };
  }

  /**
   * Authoritative status of a sent pix, by `codigoSolicitacao`. Used to settle
   * reimbursements by read-back (the domain maps the string). Returns null when
   * the id is unknown (404) — so a spoofed webhook referencing a bogus id is a
   * no-op. Requires the `pagamento-pix.read` scope.
   */
  async getTransferStatus(
    providerTransferId: string,
  ): Promise<{ status: string } | null> {
    const config = await this.requireConfig();
    const res = await this.authedGetRetry(
      config,
      `/banking/v2/pix/${encodeURIComponent(providerTransferId)}`,
    );

    if (res.status === 404) return null;
    if (res.status < 200 || res.status >= 300) {
      // Error bodies don't carry the pix key — safe to log for diagnostics.
      console.error("[inter] consulta pix falhou", res.status, res.body);
      throw new ValidationError(
        parseInterError(res.body) ??
          `Falha ao consultar o pix no Inter (${res.status}).`,
      );
    }
    try {
      const status = extractPixStatus(JSON.parse(res.body));
      // Log only the mapped status (never the body — it holds the pix key/PII).
      console.log("[inter] consulta pix", providerTransferId, "->", status);
      return status ? { status } : null;
    } catch {
      return null;
    }
  }

  /**
   * Balance (`GET /banking/v2/saldo`, scope `extrato.read`). Without `date` it
   * is the balance now; with `date` (YYYY-MM-DD, `dataSaldo`) it is the balance
   * at the END of that day — the anchor the statement uses to rebuild the
   * running "Saldo" column the bank prints. `total` = available + blocked, the
   * "Saldo Total (bloq + disp)" of the official statement.
   */
  async getBalance(
    opts: { date?: string } = {},
  ): Promise<{ available: number; total: number } | null> {
    const config = await this.requireConfig();
    const query = opts.date ? `?dataSaldo=${encodeURIComponent(opts.date)}` : "";
    const res = await this.authedGetRetry(config, `/banking/v2/saldo${query}`);
    if (res.status < 200 || res.status >= 300) {
      throw new ValidationError(
        parseInterError(res.body) ??
          `Falha ao consultar o saldo no Inter (${res.status}).`,
      );
    }
    try {
      const b = JSON.parse(res.body) as {
        disponivel?: number | string;
        bloqueadoCheque?: number | string;
        bloqueadoJudicialmente?: number | string;
        bloqueadoAdministrativo?: number | string;
      };
      const available = toNumber(b.disponivel);
      const blocked =
        toNumber(b.bloqueadoCheque) +
        toNumber(b.bloqueadoJudicialmente) +
        toNumber(b.bloqueadoAdministrativo);
      return { available, total: Math.round((available + blocked) * 100) / 100 };
    } catch {
      return null;
    }
  }

  /**
   * Statement in a date range. Tenta o extrato **COMPLETO**
   * (`GET /banking/v2/extrato/completo`, paginado) porque é o único que traz
   * `detalhes` — e é lá que está QUEM pagou. O extrato simples diz "Pix
   * recebido" e um valor, o que não identifica ninguém.
   *
   * Cai no `/extrato` simples se o completo falhar (escopo não concedido,
   * indisponibilidade): a tela do Financeiro continua de pé, só sem o pagador.
   */
  async getStatement(range: {
    start: string;
    end: string;
  }): Promise<{ items: BankTransaction[]; warnings?: string[] }> {
    try {
      return await this.getDetailedStatement(range);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      console.warn("[inter] extrato completo indisponível, usando o simples:", reason);
      const simple = await this.getSimpleStatement(range);
      // Not silent: without the detailed statement there is no payer/payee and
      // no transaction id (the line falls back to the composite key), so the
      // screen says the statement is degraded instead of looking complete.
      return {
        ...simple,
        warnings: [
          "O extrato completo do Inter não respondeu; as linhas vieram do extrato simples, sem quem pagou/recebeu. A conciliação dos pix fica parada até ele voltar.",
        ],
      };
    }
  }

  /** `GET /banking/v2/extrato` — sem `detalhes`, logo sem pagador. */
  private async getSimpleStatement(range: {
    start: string;
    end: string;
  }): Promise<{ items: BankTransaction[] }> {
    const config = await this.requireConfig();
    const query = `?dataInicio=${encodeURIComponent(range.start)}&dataFim=${encodeURIComponent(range.end)}`;
    const res = await this.authedGetRetry(config, `/banking/v2/extrato${query}`);
    if (res.status < 200 || res.status >= 300) {
      throw new ValidationError(
        parseInterError(res.body) ??
          `Falha ao consultar o extrato no Inter (${res.status}).`,
      );
    }
    let b: { transacoes?: RawInterTransaction[] };
    try {
      b = JSON.parse(res.body) as { transacoes?: RawInterTransaction[] };
    } catch {
      // An unreadable answer is a failure, not "no movement": an empty list
      // would show the period with zero in and zero out.
      throw new ValidationError("O Inter devolveu um extrato ilegível. Tente de novo em alguns minutos.");
    }
    return { items: (b.transacoes ?? []).map(toBankTransaction) };
  }

  /**
   * `GET /banking/v2/extrato/completo` — paginado (0-based). Percorre as
   * páginas até acabar, com teto para um período absurdo não virar uma consulta
   * infinita.
   */
  private async getDetailedStatement(range: {
    start: string;
    end: string;
  }): Promise<{ items: BankTransaction[] }> {
    const config = await this.requireConfig();
    const items: BankTransaction[] = [];

    for (let page = 0; page < DETAILED_STATEMENT_MAX_PAGES; page++) {
      const query =
        `?dataInicio=${encodeURIComponent(range.start)}` +
        `&dataFim=${encodeURIComponent(range.end)}` +
        `&pagina=${page}&tamanhoPagina=${DETAILED_STATEMENT_PAGE_SIZE}`;
      const res = await this.authedGetRetry(
        config,
        `/banking/v2/extrato/completo${query}`,
      );
      if (res.status < 200 || res.status >= 300) {
        throw new ValidationError(
          parseInterError(res.body) ??
            `Falha ao consultar o extrato completo no Inter (${res.status}).`,
        );
      }

      const body = JSON.parse(res.body) as {
        transacoes?: RawInterTransaction[];
        totalPaginas?: number;
        ultimaPagina?: boolean;
      };
      const batch = body.transacoes ?? [];
      items.push(...batch.map(toBankTransaction));

      const totalPages = Number(body.totalPaginas ?? 0);
      const isLast =
        body.ultimaPagina === true ||
        batch.length < DETAILED_STATEMENT_PAGE_SIZE ||
        (totalPages > 0 && page >= totalPages - 1);
      if (isLast) break;
    }

    return { items };
  }

  /**
   * Official statement PDF (`GET /banking/v2/extrato/exportar`, scope
   * `extrato.read`). Inter returns `{ pdf: base64 }`; we decode to bytes so the
   * route can serve it as a download for the accountant.
   */
  async exportStatementPdf(range: {
    start: string;
    end: string;
  }): Promise<Uint8Array> {
    const config = await this.requireConfig();
    const query = `?dataInicio=${encodeURIComponent(range.start)}&dataFim=${encodeURIComponent(range.end)}`;
    const res = await this.authedGetRetry(
      config,
      `/banking/v2/extrato/exportar${query}`,
    );
    if (res.status < 200 || res.status >= 300) {
      throw new ValidationError(
        parseInterError(res.body) ??
          `Falha ao exportar o extrato do Inter (${res.status}).`,
      );
    }
    let base64: string;
    try {
      base64 = (JSON.parse(res.body) as { pdf?: string }).pdf ?? "";
    } catch {
      throw new ValidationError("Resposta de export do Inter em formato inesperado.");
    }
    if (!base64) throw new ValidationError("Inter não retornou o PDF do extrato.");
    return new Uint8Array(Buffer.from(base64, "base64"));
  }

  /**
   * Authenticated GET with retry on the Inter sandbox's intermittent 5xx
   * ("Erro desconhecido"). GETs are idempotent, so retrying is safe.
   */
  private async authedGetRetry(
    config: InterConfig,
    path: string,
  ): Promise<{ status: number; body: string }> {
    let res = await this.authedRequest(config, { method: "GET", path });
    for (let attempt = 1; attempt < 3 && res.status >= 500; attempt++) {
      await new Promise((r) => setTimeout(r, 600 * attempt));
      res = await this.authedRequest(config, { method: "GET", path });
    }
    return res;
  }

  /** Port method: register the transfer/pix callback (banking `pix-pagamento`). */
  registerTransferWebhook(callbackUrl: string): Promise<{ url: string }> {
    return this.registerWebhook(callbackUrl, "pix-pagamento");
  }

  /**
   * Register the pix-RECEIVED callback (Pix API `PUT /pix/v2/webhook/{chave}`,
   * scope `webhook.write`). Per receiving key — skipped (null) when none is set.
   */
  async registerPixInWebhook(
    callbackUrl: string,
  ): Promise<{ url: string | null }> {
    const config = await this.requireConfig();
    const chave = normalizeReceivingKey(config.pixReceivingKey);
    if (!chave) return { url: null };
    const res = await this.authedRequest(config, {
      method: "PUT",
      path: `/pix/v2/webhook/${encodeURIComponent(chave)}`,
      body: { webhookUrl: callbackUrl },
    });
    if (res.status === 401 || res.status === 403) {
      throw new ValidationError(
        `O Inter recusou o registro (${res.status}): o token não tem o escopo webhook.write. Na aplicação do Internet Banking, habilite a permissão de webhook do Pix e acrescente "webhook.read webhook.write" nos escopos salvos aqui.`,
      );
    }
    if (res.status < 200 || res.status >= 300) {
      // O corpo da recusa vai junto: um 403 seco não diz se o problema é a
      // chave, a conta ou o produto — e sem isso a investigação vira adivinhação.
      throw new ValidationError(
        parseInterError(res.body) ??
          `Falha ao registrar o webhook de pix recebido (${res.status}). Resposta do Inter: ${truncate(res.body)}`,
      );
    }
    return { url: callbackUrl };
  }

  /**
   * The pix-RECEIVED callback registered for the receiving key (Pix API
   * `GET /pix/v2/webhook/{chave}`, scope `webhook.read`). 404 = none.
   */
  async getPixInWebhook(): Promise<{ url: string | null; hasKey: boolean }> {
    const config = await this.requireConfig();
    const chave = normalizeReceivingKey(config.pixReceivingKey);
    if (!chave) return { url: null, hasKey: false };
    const res = await this.authedGetRetry(
      config,
      `/pix/v2/webhook/${encodeURIComponent(chave)}`,
    );
    if (res.status === 404) return { url: null, hasKey: true };
    if (res.status === 401 || res.status === 403) {
      throw new ValidationError(
        `O Inter recusou a consulta (${res.status}): o token não tem o escopo webhook.read. Na aplicação do Internet Banking, habilite a permissão de webhook do Pix e acrescente "webhook.read webhook.write" nos escopos salvos aqui.`,
      );
    }
    if (res.status < 200 || res.status >= 300) {
      throw new ValidationError(
        parseInterError(res.body) ??
          `Falha ao consultar o webhook de pix recebido (${res.status}).`,
      );
    }
    try {
      const b = JSON.parse(res.body) as { webhookUrl?: string };
      return { url: b.webhookUrl ?? null, hasKey: true };
    } catch {
      return { url: null, hasKey: true };
    }
  }

  /**
   * Count pix received in a pix-recebimento callback (BACEN shape `{pix:[…]}`).
   * Never throws — a malformed body yields 0.
   */
  async parsePixReceivedWebhook(
    rawBody: string,
  ): Promise<{ received: number; endToEndIds: string[] }> {
    try {
      const b = JSON.parse(rawBody) as { pix?: unknown[] };
      const pix = Array.isArray(b.pix) ? b.pix : [];
      const endToEndIds = pix.flatMap((p) => {
        const id = (p as { endToEndId?: unknown } | null)?.endToEndId;
        return typeof id === "string" && id.trim() ? [id.trim()] : [];
      });
      return { received: pix.length, endToEndIds };
    } catch {
      return { received: 0, endToEndIds: [] };
    }
  }

  /**
   * The callback URL currently registered at the Inter for a banking webhook
   * type (default `pix-pagamento`). Requires `webhook-banking.read`. Returns null
   * when none is registered (404).
   */
  async getRegisteredWebhook(
    type = "pix-pagamento",
  ): Promise<{ url: string | null }> {
    const config = await this.requireConfig();
    const res = await this.authedGetRetry(
      config,
      `/banking/v2/webhooks/${type}`,
    );
    if (res.status === 404) return { url: null };
    if (res.status < 200 || res.status >= 300) {
      throw new ValidationError(
        parseInterError(res.body) ??
          `Falha ao consultar o webhook no Inter (${res.status}).`,
      );
    }
    try {
      const b = JSON.parse(res.body) as { webhookUrl?: string };
      return { url: b.webhookUrl ?? null };
    } catch {
      return { url: null };
    }
  }

  /**
   * Register (idempotent PUT) the callback URL for a banking webhook type
   * (default `pix-pagamento` — sent-pix status changes). Requires the
   * `webhook-banking.write` scope and a PUBLICLY reachable URL (prod). Returns
   * the URL registered.
   */
  async registerWebhook(
    webhookUrl: string,
    type = "pix-pagamento",
  ): Promise<{ url: string }> {
    const config = await this.requireConfig();
    const res = await this.authedRequest(config, {
      method: "PUT",
      path: `/banking/v2/webhooks/${type}`,
      body: { webhookUrl },
    });
    if (res.status < 200 || res.status >= 300) {
      throw new ValidationError(
        parseInterError(res.body) ??
          `Falha ao registrar o webhook no Inter (${res.status}).`,
      );
    }
    return { url: webhookUrl };
  }

  /**
   * Parse an inbound banking webhook: just the transfer ids (codigoSolicitacao).
   * The caller re-reads each real status via getTransferStatus — the payload is
   * never trusted. Never throws (malformed body → empty list).
   */
  async parseTransferWebhook(
    rawBody: string,
  ): Promise<{ transferIds: string[] }> {
    try {
      return { transferIds: extractSolicitationCodes(JSON.parse(rawBody)) };
    } catch {
      return { transferIds: [] };
    }
  }

  async testConnection(): Promise<BankConnectionInfo> {
    // Force a fresh issue so the test reflects the credentials as configured now.
    const token = await this.issueToken(await this.requireConfig());
    return {
      scopes: token.scope ? token.scope.split(/\s+/).filter(Boolean) : [],
      expiresIn: token.expiresIn,
      tokenType: token.tokenType,
    };
  }

  /**
   * Access token for the current config, cached until near expiry. Reused by the
   * future pix/extrato adapters — the token machinery lives here, once.
   */
  async getAccessToken(): Promise<string> {
    const config = await this.requireConfig();
    const fingerprint = `${config.baseUrl}|${config.clientId}|${config.scopes}`;
    if (
      this.cache &&
      this.cache.fingerprint === fingerprint &&
      Date.now() < this.cache.expiresAt
    ) {
      return this.cache.accessToken;
    }
    const token = await this.issueToken(config);
    return token.accessToken;
  }

  private async requireConfig(): Promise<InterConfig> {
    const config = await this.getConfig();
    const missing = (["baseUrl", "clientId", "clientSecret", "scopes", "certificate", "privateKey"] as const).filter(
      (k) => !config[k]?.trim(),
    );
    if (missing.length) {
      throw new ValidationError(
        `Integração do Inter incompleta: preencha ${missing.join(", ")} em Empresa → Integrações.`,
      );
    }
    return config;
  }

  private async issueToken(config: InterConfig): Promise<CachedToken> {
    const body = new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      grant_type: "client_credentials",
      scope: config.scopes.trim(),
    }).toString();

    const res = await this.httpsRequest(config, {
      method: "POST",
      path: "/oauth/v2/token",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });

    if (res.status < 200 || res.status >= 300) {
      const message = parseInterError(res.body);
      if (res.status === 401 || res.status === 403) {
        // 502, never 401: a 401 from OUR API means "your session ended" and
        // logs the person out of the webapp.
        throw new ProviderError(
          `O Inter recusou as credenciais (${res.status})${message ? `: ${message}` : ""}. Confira o Client ID, o Client Secret, o certificado e a chave da integração, e se cada escopo marcado aqui foi liberado nela no Internet Banking.`,
        );
      }
      throw new ValidationError(
        message ?? `Falha ao autenticar no Inter (${res.status}).`,
      );
    }

    let parsed: InterTokenResponse;
    try {
      parsed = JSON.parse(res.body) as InterTokenResponse;
    } catch {
      throw new ValidationError("Resposta de token do Inter em formato inesperado.");
    }
    if (!parsed.access_token) {
      throw new ValidationError("Inter não retornou access_token.");
    }

    const token: CachedToken = {
      fingerprint: `${config.baseUrl}|${config.clientId}|${config.scopes}`,
      accessToken: parsed.access_token,
      scope: parsed.scope ?? "",
      tokenType: parsed.token_type ?? "Bearer",
      expiresIn: parsed.expires_in ?? 0,
      expiresAt: Date.now() + Math.max(0, (parsed.expires_in ?? 0) * 1000 - EXPIRY_SKEW_MS),
    };
    this.cache = token;
    return token;
  }

  /**
   * Authenticated (Bearer) JSON call over mTLS — the shape every banking/pix
   * endpoint uses. Attaches the token, `x-conta-corrente` (when set) and
   * `x-id-idempotente` (when given). Reuses the cached token.
   */
  private async authedRequest(
    config: InterConfig,
    opts: {
      method: "GET" | "POST" | "PUT" | "DELETE";
      path: string;
      body?: unknown;
      idempotencyKey?: string;
    },
  ): Promise<{ status: number; body: string }> {
    const token = await this.getAccessToken();
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };
    if (config.contaCorrente?.trim()) {
      headers["x-conta-corrente"] = config.contaCorrente.trim();
    }
    if (opts.idempotencyKey) headers["x-id-idempotente"] = opts.idempotencyKey;
    return this.httpsRequest(config, {
      method: opts.method,
      path: opts.path,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  }

  /**
   * Low-level mTLS HTTP call (client cert + key on the TLS connection). Shared by
   * the token exchange and every authenticated call, so the TLS setup lives once.
   */
  private httpsRequest(
    config: InterConfig,
    opts: {
      method: "GET" | "POST" | "PUT" | "DELETE";
      path: string;
      headers?: Record<string, string>;
      body?: string;
    },
  ): Promise<{ status: number; body: string }> {
    const url = new URL(opts.path, config.baseUrl);
    const headers: Record<string, string | number> = {
      Accept: "application/json",
      ...opts.headers,
    };
    if (opts.body !== undefined) {
      headers["Content-Length"] = Buffer.byteLength(opts.body);
    }
    return new Promise((resolve, reject) => {
      const req = nodeHttpsRequest(
        {
          hostname: url.hostname,
          port: url.port || 443,
          path: url.pathname + url.search,
          method: opts.method,
          cert: normalizePem(config.certificate),
          key: normalizePem(config.privateKey),
          headers,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (c: Buffer) => chunks.push(c));
          res.on("end", () =>
            resolve({
              status: res.statusCode ?? 0,
              body: Buffer.concat(chunks).toString("utf8"),
            }),
          );
        },
      );
      req.on("error", (err: NodeJS.ErrnoException) => {
        // A bad cert/key pair or wrong PEM shows up as a TLS error here.
        reject(
          new ValidationError(
            `Erro de conexão mTLS com o Inter: ${err.message}. Confira certificado e chave privada.`,
          ),
        );
      });
      if (opts.body !== undefined) req.write(opts.body);
      req.end();
    });
  }
}

/**
 * Pull the pix status out of a `GET /banking/v2/pix/{codigo}` body. Inter has
 * wrapped this differently across versions, so we look for `status` at the top
 * level and under the common wrappers, falling back to `tipoRetorno`.
 */
function extractPixStatus(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const wrappers = ["transacaoPix", "pagamento", "pix"];
  for (const w of wrappers) {
    const inner = b[w];
    if (inner && typeof inner === "object") {
      const s = (inner as Record<string, unknown>).status;
      if (typeof s === "string") return s;
    }
  }
  if (typeof b.status === "string") return b.status;
  if (typeof b.tipoRetorno === "string") return b.tipoRetorno;
  return null;
}

/**
 * Collect every `codigoSolicitacao` referenced anywhere in a webhook payload
 * (Inter may deliver a single object or an array of events, and nests the field
 * differently by type). We only use these to look up OUR transfers and re-check
 * their real status — the payload itself is never trusted for the status.
 */
export function extractSolicitationCodes(body: unknown): string[] {
  const found = new Set<string>();
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (node && typeof node === "object") {
      for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
        if (key === "codigoSolicitacao" && typeof value === "string") {
          found.add(value);
        } else {
          walk(value);
        }
      }
    }
  };
  walk(body);
  return [...found];
}

/**
 * Deterministic RFC-4122 UUID (v5-style) from a seed, so a given reimbursement
 * id always maps to the same idempotency key (a retry dedups at the Inter) while
 * satisfying its UUID format check. Not for security — just a stable format map.
 */
function deterministicUuid(seed: string): string {
  const h = createHash("sha1").update(seed).digest();
  const b = Buffer.from(h.subarray(0, 16));
  b[6] = (b[6] & 0x0f) | 0x50; // version 5
  b[8] = (b[8] & 0x3f) | 0x80; // variant
  const hex = b.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Parse an Inter money field that may arrive as a number or a string. */
function toNumber(v: number | string | undefined | null): number {
  if (typeof v === "number") return v;
  if (typeof v === "string") {
    // Accept "10.00" and (defensively) "10,00".
    const n = Number(v.replace(/\./g, (m, i, s) => (s.includes(",") ? "" : m)).replace(",", "."));
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

/**
 * Format a pix key for Inter's `destinatario.chave` (it infers the type from the
 * shape). Digits for CPF/CNPJ, E.164 (+55…) for phone, as-is for email/EVP.
 */
/**
 * A chave de recebimento vai no CAMINHO da URL e precisa bater EXATAMENTE com a
 * que está registrada no banco. Tiramos só a máscara de CPF/CNPJ — que é o que
 * se digita por reflexo e o que o banco nunca guarda — e deixamos o resto
 * intacto: e-mail, chave aleatória e telefone não têm formatação "óbvia" para
 * remover, e adivinhar ali quebraria uma chave que estava certa.
 */
function normalizeReceivingKey(raw: string | undefined): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return "";
  const digits = trimmed.replace(/\D/g, "");
  const masked = /^[\d.\-/\s]+$/.test(trimmed);
  if (masked && (digits.length === 11 || digits.length === 14)) return digits;
  return trimmed;
}

function formatPixKey(type: TransferPixKeyType, key: string): string {
  const trimmed = key.trim();
  if (type === "EMAIL" || type === "EVP") return trimmed;
  const digits = trimmed.replace(/\D/g, "");
  if (type === "PHONE") {
    return trimmed.startsWith("+") ? trimmed : `+55${digits}`;
  }
  return digits; // CPF / CNPJ
}

/**
 * Pull a human message out of an Inter error body. OAuth errors come as
 * {error, error_description}; the CDPJ API errors as {title, detail, violacoes}.
 */
/** Corpo de erro do provedor numa mensagem de tela, sem despejar o mundo. */
function truncate(raw: string, max = 300): string {
  const text = (raw ?? "").trim();
  if (!text) return "(vazia)";
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function parseInterError(raw: string): string | null {
  try {
    const b = JSON.parse(raw) as {
      error_description?: string;
      error?: string;
      detail?: string;
      title?: string;
      message?: string;
      violacoes?: Array<{ razao?: string; propriedade?: string }>;
    };
    const violations = (b.violacoes ?? [])
      .map((v) => [v.propriedade, v.razao].filter(Boolean).join(": "))
      .filter(Boolean);
    return (
      b.error_description ||
      b.detail ||
      b.message ||
      b.title ||
      b.error ||
      (violations.length ? violations.join(" · ") : null)
    );
  } catch {
    return null;
  }
}
