import { NextResponse } from "next/server";
import { notFoundLabel } from "@/lib/labels";
import { claimRequestKey } from "@/infra/http/request-keys";
import { z, ZodError } from "zod";
import {
  DomainError,
  ForbiddenError,
  isDomainError,
  isNotFoundError,
  UnauthorizedError,
} from "@/core/shared/errors";
import { normalizePageQuery } from "@/core/shared/pagination";
import { SIGNATURE_MAX_AGE_MS, verifyServiceSignature } from "@/core/oauth/service-signature";
import { env } from "@/infra/config/env";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { bearerFrom, signApiToken, verifyApiToken, VIEW_AS_MAX_AGE } from "@/lib/api-token";
import type { CustomerSession } from "@/lib/customer-auth";
import { isPwaRequest, touchPwaUsage } from "@/lib/pwa-usage";
import type { StaffSession } from "@/lib/staff-auth";

/**
 * Plumbing for `/api/v1/*` — the JSON API the SPA (pistalivre-webapp) consumes.
 * Middleware doesn't cover `/api/*`, so every v1 route defends itself: Bearer
 * auth (no cookie), CORS for the SPA origins and one error body shape the front
 * reads verbatim: `{ error: { code, message, fields? } }`.
 */

type Fields = Record<string, string>;

/**
 * An error only the transport knows (`DUPLICATE_RENT`, `PARTIAL`…): the SPA
 * branches on `code`, never on the text. `fields` like any 422.
 */
export class ApiError extends DomainError {
  constructor(
    readonly code: string,
    readonly httpStatus: number,
    message: string,
    readonly details?: Fields,
  ) {
    super(message);
  }
}

function errorBody(code: string, message: string, fields?: Fields) {
  return { error: fields ? { code, message, fields } : { code, message } };
}

/**
 * `a.b` → first message, the way a form shows one error per field. Schemas
 * carry PT messages; one that doesn't (Zod's English default, e.g. a bad enum
 * in a query param) becomes a generic "Valor inválido" instead of leaking.
 */
function zodFields(error: ZodError): Fields {
  const fields: Fields = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_";
    const zodDefault = z.defaultErrorMap(issue, { defaultError: "", data: undefined })
      .message;
    fields[key] ??= issue.message === zodDefault ? "Valor inválido" : issue.message;
  }
  return fields;
}


/**
 * ZodError by shape, not `instanceof`: a schema parsed inside core/ can come
 * from another bundle graph's copy of zod (same gotcha as domain errors).
 */
function isZodError(error: unknown): error is ZodError {
  return (
    error instanceof ZodError ||
    (error instanceof Error &&
      error.name === "ZodError" &&
      Array.isArray((error as { issues?: unknown }).issues))
  );
}

/** Status from `httpStatus` (duck-typed, see core/shared/errors). */
export function apiErrorResponse(error: unknown): NextResponse {
  if (isZodError(error)) {
    return NextResponse.json(
      errorBody("VALIDATION_ERROR", "Dados inválidos", zodFields(error)),
      { status: 422 },
    );
  }
  if (isDomainError(error)) {
    const details = (error as { details?: unknown }).details;
    const fields =
      details && typeof details === "object" && !Array.isArray(details)
        ? (Object.fromEntries(
            Object.entries(details).filter(([, v]) => typeof v === "string"),
          ) as Fields)
        : undefined;
    const message = isNotFoundError(error)
      ? notFoundLabel(error.entity)
      : error.message;
    return NextResponse.json(
      errorBody(
        error.code,
        message,
        fields && Object.keys(fields).length > 0 ? fields : undefined,
      ),
      { status: error.httpStatus },
    );
  }
  console.error("[api/v1 unhandled]", error);
  return NextResponse.json(
    errorBody("INTERNAL_ERROR", "Algo deu errado"),
    { status: 500 },
  );
}

/** CORS headers for an allowed SPA origin (none for any other — browser blocks). */
function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("origin");
  if (!origin || !env.WEBAPP_ORIGIN.includes(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Authorization,Content-Type,Idempotency-Key,X-Client-Mode",
    "Access-Control-Max-Age": "600",
    // Non-blocking notice of a successful write (URI-encoded text).
    "Access-Control-Expose-Headers": "X-Warning",
    Vary: "Origin",
  };
}

export function withCors(req: Request, res: Response): Response {
  for (const [k, v] of Object.entries(corsHeaders(req))) res.headers.set(k, v);
  return res;
}

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Wraps a v1 route handler: maps thrown errors to the standard body and adds
 * CORS to every response (errors included, or the SPA can't read a 401).
 */
export function apiRoute<Ctx = unknown>(
  handler: (req: Request, ctx: Ctx) => Promise<Response>,
) {
  return async (req: Request, ctx: Ctx): Promise<Response> => {
    let res: Response;
    try {
      res = await handler(req, ctx);
    } catch (error) {
      res = apiErrorResponse(error);
    }
    // A write went through: the universal search catches up (debounced, never throws).
    if (!READ_METHODS.has(req.method) && res.status < 400) container.searchIndex.schedule();
    return withCors(req, res);
  };
}

/** `export const OPTIONS = preflight;` in every v1 route. */
export function preflight(req: Request): Response {
  return withCors(req, new Response(null, { status: 204 }));
}

export type BearerIdentity =
  | ({ kind: "user" } & StaffSession)
  | ({ kind: "customer"; role: "CUSTOMER" } & CustomerSession)
  | ({ kind: "partner"; role: "PARTNER" } & PartnerSession);

/** Who is behind an app.parceiro Bearer. */
export interface PartnerSession {
  id: string;
  name: string;
  email: string;
  /** An ADMIN seeing the area as the partner ("Ver como o parceiro"): their user id. Read only. */
  viewedBy: string | null;
  /** Previewing: drafts show too (the admin validates before the partner signs). */
  preview: boolean;
}

/**
 * Signs a Bearer with the row's CURRENT `tokenVersion` — the only way v1 should
 * issue one, so a later password change revokes it.
 */
export async function issueApiToken(
  kind: "user" | "customer" | "partner",
  id: string,
  role: string,
): Promise<string> {
  const row =
    kind === "user"
      ? await prisma.user.findUnique({ where: { id }, select: { tokenVersion: true } })
      : kind === "customer"
        ? await prisma.customer.findUnique({ where: { id }, select: { tokenVersion: true } })
        : await prisma.partner.findUnique({ where: { id }, select: { tokenVersion: true } });
  return signApiToken({ id, role, kind, ver: row?.tokenVersion ?? 0 });
}

/**
 * Whoever is behind the request's Bearer — staff or portal customer — or null.
 * Re-reads the row, so a deleted account stops working at once instead of
 * riding its token for 30 days, and a token older than the last password
 * change (`tokenVersion`) is refused.
 */
export async function getBearer(req: Request): Promise<BearerIdentity | null> {
  const identity = await resolveBearer(req);
  // From the installed app: records the PWA use (fire-and-forget).
  if (identity && identity.kind !== "partner" && isPwaRequest(req)) touchPwaUsage(identity.kind, identity.id);
  return identity;
}

async function resolveBearer(req: Request): Promise<BearerIdentity | null> {
  const token = bearerFrom(req.headers.get("authorization"));
  const payload = token ? await verifyApiToken(token) : null;
  if (!payload) return null;

  if (payload.kind === "user") {
    const user = await prisma.user.findUnique({
      where: { id: payload.id },
      select: { id: true, name: true, email: true, role: true, tokenVersion: true },
    });
    if (!user || user.tokenVersion !== payload.ver) return null;
    return { kind: "user", id: user.id, name: user.name, email: user.email, role: user.role };
  }
  if (payload.kind === "customer") {
    const customer = await prisma.customer.findUnique({
      where: { id: payload.id },
      select: {
        id: true,
        name: true,
        email: true,
        tokenVersion: true,
        portalBlockedAt: true,
        _count: { select: { rentals: true } },
      },
    });
    if (!customer || customer.tokenVersion !== payload.ver) return null;
    // Portal rule (2026-12-22): only with a rental, and not suspended by the
    // team — an open session of someone who lost access falls here.
    if (customer.portalBlockedAt || customer._count.rentals === 0) return null;
    return {
      kind: "customer",
      role: "CUSTOMER",
      id: customer.id,
      name: customer.name,
      email: customer.email,
    };
  }
  if (payload.kind === "partner" && payload.viewAs) {
    // "Ver como o parceiro": the admin who minted it must still be an admin;
    // the partner may have no access of their own yet (validated before signing).
    const [admin, partner] = await Promise.all([
      prisma.user.findUnique({ where: { id: payload.viewAs }, select: { role: true, tokenVersion: true } }),
      prisma.partner.findUnique({ where: { id: payload.id }, select: { id: true, name: true, email: true, tokenVersion: true } }),
    ]);
    if (!admin || admin.role !== "ADMIN" || !partner) return null;
    return { kind: "partner", role: "PARTNER", id: partner.id, name: partner.name, email: partner.email, viewedBy: payload.viewAs, preview: true };
  }
  if (payload.kind === "partner") {
    const partner = await prisma.partner.findUnique({
      where: { id: payload.id },
      select: { id: true, name: true, email: true, active: true, passwordHash: true, tokenVersion: true },
    });
    // Deactivated or access removed: out at once, whatever the token says.
    if (!partner || !partner.active || !partner.passwordHash || partner.tokenVersion !== payload.ver) return null;
    return { kind: "partner", role: "PARTNER", id: partner.id, name: partner.name, email: partner.email, viewedBy: null, preview: false };
  }
  return null;
}

/**
 * "Último acesso" by activity, like the Next layouts: the repository only
 * writes when the stored value is older than 5 min; this in-process stamp
 * (globalThis, like the rate limiter) skips even that query for the next 5 min.
 * Fire-and-forget — a failed touch never fails the request.
 */
const SEEN_TTL_MS = 5 * 60 * 1000;
const seenStore = ((globalThis as unknown as { __plLastSeen?: Map<string, number> }).__plLastSeen ??=
  new Map<string, number>());

function touchLastSeen(kind: "user" | "customer" | "partner", id: string): void {
  const key = `${kind}:${id}`;
  const now = Date.now();
  if ((seenStore.get(key) ?? 0) > now - SEEN_TTL_MS) return;
  seenStore.set(key, now);
  const touch =
    kind === "user"
      ? container.users.touchLastSeen(id)
      : kind === "customer"
        ? container.customers.touchLastSeen(id)
        : container.partners.touchLastSeen(id);
  touch.catch((error: unknown) => console.warn("[api/v1] touchLastSeen failed", error));
}

/** Staff behind a request that may come through a service app (see below). */
export type ActingStaff = StaffSession & {
  clientId: string | null;
  /** Through a service app: the number that wrote (may be one of the person's extra phones). */
  actingPhone?: string;
};

/**
 * Signatures already used (replay guard), in Postgres so a captured request
 * can't be replayed after a restart or against another instance. A signature
 * is claimed once for twice its validity window.
 */
async function claimSignature(signature: string, now: number): Promise<boolean> {
  return claimRequestKey(`sig:${signature}`, "SIGNATURE", new Date(now + SIGNATURE_MAX_AGE_MS * 2));
}

/**
 * The staff user behind the request: their own Bearer (`clientId: null`) or a
 * SERVICE APP — an interface like the WhatsApp bot — acting as the person whose
 * phone it sends in `X-Acting-Phone` (`clientId` = the app, for the audit).
 * The app SIGNS each request (`core/oauth/service-signature.ts`): its secret
 * never travels, a changed phone/body breaks the signature, and a captured
 * request can't be replayed. Only routes that call this accept it.
 */
/**
 * Checks a request signed by a service app (the WhatsApp bridge): app, clock,
 * signature and replay. Null when the request is not signed at all.
 * Each signature is accepted once, so call this a single time per request.
 */
export async function verifyServiceRequest(req: Request): Promise<{ clientId: string; phone: string } | null> {
  const signature = req.headers.get("x-locari-signature");
  if (!signature) return null;
  const clientId = req.headers.get("x-locari-client") ?? "";
  const phone = req.headers.get("x-acting-phone") ?? "";
  const secrets = clientId ? await container.oauth.serviceSecrets(clientId) : null;
  if (!secrets) throw new UnauthorizedError("Aplicativo de serviço inválido ou bloqueado");
  const now = Date.now();
  const parts = {
    timestamp: req.headers.get("x-locari-timestamp") ?? "",
    method: req.method,
    path: new URL(req.url).pathname,
    phone,
    body: await req.clone().text(),
  };
  // During a rotation the previous secret still works, until the app signs
  // with the new one — then the previous one is revoked.
  const withCurrent = verifyServiceSignature(secrets.current, parts, signature, now);
  const check =
    withCurrent === "bad" && secrets.previous
      ? verifyServiceSignature(secrets.previous, parts, signature, now)
      : withCurrent;
  if (check === "expired") throw new UnauthorizedError("Assinatura expirada (confira o relógio do servidor)");
  if (check !== "ok") throw new UnauthorizedError("Assinatura inválida");
  if (!(await claimSignature(signature, now))) throw new UnauthorizedError("Pedido repetido");
  if (withCurrent === "ok" && secrets.previous) await container.oauth.confirmServiceSecret(clientId);
  return { clientId, phone };
}

/** The staff user who owns this phone (main or extra numbers), or null (none, or ambiguous). */
export async function staffByPhone(phone: string): Promise<StaffSession | null> {
  // One row per number (`user_phones`, unique by canonical key): at most one person.
  const user = await container.users.findByPhone(phone);
  if (!user) return null;
  const { id, name, email, role } = user;
  return { id, name, email, role };
}

/**
 * Who is calling a route the bridge also uses: the staff behind the Bearer,
 * the staff behind the phone of a signed request, or — signed, but the phone
 * is not staff — `{ service }` (a customer or a stranger writing to the bot).
 */
export async function resolveStaffOrServiceCaller(
  req: Request,
): Promise<{ staff: ActingStaff; service: null } | { staff: null; service: { clientId: string; phone: string } }> {
  const service = await verifyServiceRequest(req);
  if (!service) return { staff: { ...(await requireBearerStaff(req)), clientId: null }, service: null };
  const user = await staffByPhone(service.phone);
  if (!user) return { staff: null, service };
  touchLastSeen("user", user.id);
  return { staff: { ...user, clientId: service.clientId, actingPhone: service.phone }, service: null };
}

export async function requireStaffOrService(req: Request): Promise<ActingStaff> {
  const caller = await resolveStaffOrServiceCaller(req);
  // 403, not 401: the app is fine, this person (customer, partner, stranger) may not use it.
  if (!caller.staff) throw new ForbiddenError("Telefone sem usuário da equipe");
  return caller.staff;
}

/** Bearer equivalent of `assertStaff`: the staff user, or 401. */
export async function requireBearerStaff(req: Request): Promise<StaffSession> {
  const identity = await getBearer(req);
  if (identity?.kind !== "user") {
    throw new UnauthorizedError("Apenas usuários da gestão");
  }
  const { id, name, email, role } = identity;
  touchLastSeen("user", id);
  return { id, name, email, role };
}

/** Portal counterpart: the customer behind the Bearer, or 401. */
export async function requireBearerCustomer(
  req: Request,
): Promise<CustomerSession> {
  const identity = await getBearer(req);
  if (identity?.kind !== "customer") {
    throw new UnauthorizedError("Apenas clientes");
  }
  touchLastSeen("customer", identity.id);
  return { id: identity.id, name: identity.name, email: identity.email };
}

/** app.parceiro counterpart: the partner behind the Bearer, or 401. */
export async function requireBearerPartner(req: Request, opts: { write?: boolean } = {}): Promise<PartnerSession> {
  const identity = await getBearer(req);
  if (identity?.kind !== "partner") {
    throw new UnauthorizedError("Apenas parceiros");
  }
  if (opts.write && identity.viewedBy) {
    throw new ForbiddenError("Você está vendo a área como o parceiro: nada pode ser alterado daqui.");
  }
  if (!identity.viewedBy) touchLastSeen("partner", identity.id);
  return { id: identity.id, name: identity.name, email: identity.email, viewedBy: identity.viewedBy, preview: identity.preview };
}

/** "Ver como o parceiro" (ADMIN): a short-lived, read-only partner token. */
export async function issueViewAsPartnerToken(partnerId: string, adminId: string): Promise<string> {
  return signApiToken({ id: partnerId, role: "PARTNER", kind: "partner", ver: 0, viewAs: adminId }, VIEW_AS_MAX_AGE);
}

/**
 * Parses query params into a core schema, reporting errors under the PUBLIC
 * param name (`status`, not the core's `statusFilter`). `aliases` maps core
 * field → query param; `search` → `q` is always on.
 */
export function parseQuery<S extends z.ZodTypeAny>(
  schema: S,
  data: Record<string, unknown>,
  aliases: Record<string, string> = {},
): z.infer<S> {
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  const names: Record<string, string> = { search: "q", ...aliases };
  throw new ZodError(
    result.error.issues.map((issue) => ({
      ...issue,
      path: issue.path.map((p) => (typeof p === "string" ? (names[p] ?? p) : p)),
    })),
  );
}

/** `?page=&pageSize=&q=` → the shape the core list schemas take. */
export function pageParams(url: URL) {
  return {
    page: url.searchParams.get("page") ?? undefined,
    pageSize: url.searchParams.get("pageSize") ?? undefined,
    search: url.searchParams.get("q")?.trim() || undefined,
  };
}

/**
 * In-memory page for services that only expose `listAll()` (manutenções,
 * vistorias): small tables today. Same `{items,total,page,pageSize}` contract,
 * so moving to a paged repository later doesn't change the API.
 */
export function pageOf<T>(all: T[], url: URL) {
  const { page, pageSize } = normalizePageQuery({
    page: Number(url.searchParams.get("page")) || undefined,
    pageSize: Number(url.searchParams.get("pageSize")) || undefined,
  });
  const start = (page - 1) * pageSize;
  return {
    items: all.slice(start, start + pageSize),
    total: all.length,
    page,
    pageSize,
  };
}

/** Pure (the AI tools use it outside the Next runtime); kept here for the routes. */
export { matchesSearch } from "@/core/shared/search";
