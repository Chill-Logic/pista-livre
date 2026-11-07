import { NextResponse } from "next/server";
import { z, ZodError } from "zod";
import {
  isDomainError,
  isNotFoundError,
  UnauthorizedError,
} from "@/core/shared/errors";
import { env } from "@/infra/config/env";
import { prisma } from "@/infra/db/prisma";
import { bearerFrom, verifyApiToken } from "@/lib/api-token";
import type { CustomerSession } from "@/lib/customer-auth";
import type { StaffSession } from "@/lib/staff-auth";

/**
 * Plumbing for `/api/v1/*` — the JSON API the SPA (pistalivre-webapp) consumes.
 * Middleware doesn't cover `/api/*`, so every v1 route defends itself: Bearer
 * auth (no cookie), CORS for the SPA origins and one error body shape the front
 * reads verbatim: `{ error: { code, message, fields? } }`.
 */

type Fields = Record<string, string>;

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

// NotFoundError messages are built in English from the entity name ("Vehicle
// "x" was not found"); the SPA's interface is Portuguese.
const NOT_FOUND_MESSAGES: Record<string, string> = {
  Vehicle: "Veículo não encontrado",
  Rental: "Locação não encontrada",
  Locação: "Locação não encontrada",
  Customer: "Cliente não encontrado",
  Cliente: "Cliente não encontrado",
  User: "Usuário não encontrado",
  Document: "Documento não encontrado",
  Maintenance: "Manutenção não encontrada",
  Inspection: "Vistoria não encontrada",
  Supplier: "Fornecedor não encontrado",
  Contract: "Contrato não encontrado",
  ContractTemplate: "Modelo de contrato não encontrado",
  Debt: "Dívida não encontrada",
  DebtPayment: "Pagamento não encontrado",
  Lead: "Lead não encontrado",
  Proposal: "Proposta não encontrada",
};

function notFoundMessage(entity: string): string {
  return NOT_FOUND_MESSAGES[entity] ?? "Registro não encontrado";
}

/** Status from `httpStatus` (duck-typed, see core/shared/errors). */
export function apiErrorResponse(error: unknown): NextResponse {
  if (error instanceof ZodError) {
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
      ? notFoundMessage(error.entity ?? "")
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
    "Access-Control-Allow-Headers": "Authorization,Content-Type",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
}

export function withCors(req: Request, res: Response): Response {
  for (const [k, v] of Object.entries(corsHeaders(req))) res.headers.set(k, v);
  return res;
}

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
    return withCors(req, res);
  };
}

/** `export const OPTIONS = preflight;` in every v1 route. */
export function preflight(req: Request): Response {
  return withCors(req, new Response(null, { status: 204 }));
}

export type BearerIdentity =
  | ({ kind: "user" } & StaffSession)
  | ({ kind: "customer"; role: "CUSTOMER" } & CustomerSession);

/**
 * Whoever is behind the request's Bearer — staff or portal customer — or null.
 * Re-reads the row, so a deleted account stops working at once instead of
 * riding its token for 30 days.
 */
export async function getBearer(req: Request): Promise<BearerIdentity | null> {
  const token = bearerFrom(req.headers.get("authorization"));
  const payload = token ? await verifyApiToken(token) : null;
  if (!payload) return null;

  if (payload.kind === "user") {
    const user = await prisma.user.findUnique({
      where: { id: payload.id },
      select: { id: true, name: true, email: true, role: true },
    });
    return user ? { kind: "user", ...user } : null;
  }
  if (payload.kind === "customer") {
    const customer = await prisma.customer.findUnique({
      where: { id: payload.id },
      select: { id: true, name: true, email: true },
    });
    return customer ? { kind: "customer", role: "CUSTOMER", ...customer } : null;
  }
  return null;
}

/** Bearer equivalent of `assertStaff`: the staff user, or 401. */
export async function requireBearerStaff(req: Request): Promise<StaffSession> {
  const identity = await getBearer(req);
  if (identity?.kind !== "user") {
    throw new UnauthorizedError("Apenas usuários da gestão");
  }
  const { id, name, email, role } = identity;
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
  return { id: identity.id, name: identity.name, email: identity.email };
}

/** `?page=&pageSize=&q=` → the shape the core list schemas take. */
export function pageParams(url: URL) {
  return {
    page: url.searchParams.get("page") ?? undefined,
    pageSize: url.searchParams.get("pageSize") ?? undefined,
    search: url.searchParams.get("q")?.trim() || undefined,
  };
}
