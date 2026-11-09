import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { runAiTool } from "@/lib/ai-tools/runner";
import { OPEN_CORS, RESOURCE_METADATA_URL, openPreflight, requestMeta } from "@/lib/oauth/http";
import { hitRateLimit } from "@/lib/rate-limit";

export const OPTIONS = openPreflight;

/** Per authorization: plenty for an agent, a wall for a runaway loop. */
const RATE = { limit: 120, windowMs: 60_000 };

function withCors(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [key, value] of Object.entries(OPEN_CORS)) headers.set(key, value);
  return new Response(res.body, { status: res.status, headers });
}

function unauthorized(description: string): Response {
  return withCors(
    new Response(JSON.stringify({ error: "invalid_token", error_description: description }), {
      status: 401,
      headers: {
        "Content-Type": "application/json",
        "WWW-Authenticate": `Bearer resource_metadata="${RESOURCE_METADATA_URL}", error="invalid_token"`,
      },
    }),
  );
}

/**
 * POST /api/mcp — the MCP server (Streamable HTTP, stateless, JSON replies).
 * OAuth 2.1 Bearer required (discovery: /.well-known/oauth-protected-resource);
 * every call speaks for ONE person through ONE app, with that person's tools
 * right now (revoking or removing a tool applies on the next call). Everything
 * is audited: each JSON-RPC message, each tool's full input and output.
 */
export async function POST(req: Request) {
  const meta = requestMeta(req);
  const bearer = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  const principal = bearer ? await container.oauth.authenticate(bearer) : null;
  if (!principal) {
    await container.aiPermissions.audit({
      channel: "oauth", method: "auth.rejected", ...meta,
      input: { reason: bearer ? "token inválido, expirado ou revogado" : "sem token" }, ok: false,
      error: bearer ? "invalid_token" : "missing_token",
    });
    return unauthorized(bearer ? "Token inválido, expirado ou revogado." : "Autorize o acesso pelo OAuth.");
  }

  const limit = hitRateLimit(`mcp:${principal.grantId}`, RATE);
  if (!limit.allowed) {
    await container.aiPermissions.audit({
      channel: "mcp", method: "rate.limited", userId: principal.userId, clientId: principal.clientId,
      grantId: principal.grantId, ...meta, ok: false, error: "rate_limited",
    });
    return withCors(
      new Response(JSON.stringify({ error: "rate_limited", error_description: "Muitas chamadas: espere um pouco." }), {
        status: 429,
        headers: { "Content-Type": "application/json", "Retry-After": String(Math.ceil((limit.retryAfterMs ?? 60_000) / 1000)) },
      }),
    );
  }

  const user = await prisma.user.findUnique({ where: { id: principal.userId }, select: { id: true, role: true } });
  if (!user) return unauthorized("Usuário removido.");
  const tools = await container.aiPermissions.effectiveTools(user.id, user.role, "mcp");
  const allowed = new Set(tools.map((t) => t.name));

  // Audit every message except tools/call (the runner audits those, in full).
  const body = (await req.clone().json().catch(() => null)) as unknown;
  const messages = (Array.isArray(body) ? body : [body]).filter(
    (m): m is { method?: string } => typeof m === "object" && m !== null,
  );
  for (const message of messages) {
    if (message.method === "tools/call") continue;
    await container.aiPermissions.audit({
      channel: "mcp", method: message.method ?? "response", userId: user.id, clientId: principal.clientId,
      grantId: principal.grantId, ...meta, input: message,
      output: message.method === "tools/list" ? { tools: [...allowed] } : undefined, ok: true,
    });
  }

  const server = new Server(
    { name: "pista-livre", title: "Pista Livre", version: "1.0.0" },
    {
      capabilities: { tools: {} },
      instructions:
        "Ferramentas do sistema de gestão da locadora Pista Livre, em nome do usuário que autorizou este acesso. Só leitura: consultam locações, clientes, veículos, planos, modelos de contrato e leads.",
    },
  );
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: tools.map((t) => ({
      name: t.name,
      title: t.title,
      description: t.description,
      inputSchema: t.inputSchema,
      annotations: { title: t.title, readOnlyHint: t.kind === "read", openWorldHint: false },
    })),
  }));
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const outcome = await runAiTool(
      request.params.name,
      request.params.arguments ?? {},
      { channel: "mcp", userId: user.id, clientId: principal.clientId },
      allowed,
      { grantId: principal.grantId, ...meta },
    );
    return { content: [{ type: "text" as const, text: outcome.content }], isError: !outcome.ok };
  });

  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  try {
    return withCors(await transport.handleRequest(req));
  } finally {
    void server.close();
  }
}

/** Stateless server: no server-initiated stream, no sessions to end. */
function methodNotAllowed(): Response {
  return withCors(
    new Response(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message: "Método não suportado." }, id: null }), {
      status: 405,
      headers: { "Content-Type": "application/json", Allow: "POST, OPTIONS" },
    }),
  );
}

export const GET = methodNotAllowed;
export const DELETE = methodNotAllowed;
