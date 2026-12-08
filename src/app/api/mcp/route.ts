import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { container } from "@/infra/container";
import { textAttachmentBlock } from "@/infra/ai/agent/agent";
import { prisma } from "@/infra/db/prisma";
import { isDomainError } from "@/core/shared/errors";
import { confirmAction } from "@/lib/ai-tools/actions";
import { runAiTool } from "@/lib/ai-tools/runner";
import { OPEN_CORS, RESOURCE_METADATA_URL, openPreflight, requestMeta } from "@/lib/oauth/http";
import { hitRateLimit } from "@/lib/rate-limit";

export const OPTIONS = openPreflight;

/** The second step of every write tool (MCP): runs a previewed action by its token. */
const CONFIRM_TOOL = "confirmar_acao";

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
  // The second step of every write: offered only to who has a write tool.
  const canWrite = tools.some((t) => t.kind === "write");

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
      output: message.method === "tools/list" ? { tools: [...allowed, ...(canWrite ? [CONFIRM_TOOL] : [])] } : undefined,
      ok: true,
    });
  }

  const server = new Server(
    { name: "pista-livre", title: "Pista Livre", version: "1.0.0" },
    {
      capabilities: { tools: {} },
      instructions: [
        "Ferramentas do sistema de gestão da locadora de veículos Pista Livre, em nome do usuário que autorizou este acesso, com as permissões dele.",
        "Para responder, encadeie: buscar (por nome, placa, código, período ou situação) → ver (o detalhe pelo id) → histórico (pagamentos, meses, parcelas, atividades). Totais em dinheiro vêm prontos das ferramentas (resumo_financeiro, contas_do_mes, dívidas, resultado_por_cliente…): repasse, nunca some nem calcule valores você mesmo.",
        "Escritas (se liberadas) acontecem em dois passos: a ferramenta devolve uma prévia e um token; mostre a prévia, peça um \"sim\" explícito e só então chame confirmar_acao com o token.",
        "Cadastro por documentos: leia a CNH/RG/comprovante que a pessoa anexou na conversa com você e use cadastrar_cliente e criar_locacao_rascunho. Para guardar os arquivos no cadastro, peça que ela os envie no sistema (listar_anexos_enviados devolve o link e os anexo_id). Não invente dados: o que estiver ilegível, pergunte.",
        "Contrato: abrir_rascunho_contrato devolve o texto e o rascunho_id; edite com trechos pequenos passando o rascunho_id. A pessoa vê as mudanças ao vivo no sistema; gerar o PDF e mandar para assinatura ela faz lá.",
        "Se nenhuma ferramenta responder ao que a pessoa pediu, chame registrar_pergunta_sem_resposta com a pergunta e o motivo antes de responder.",
        "O sistema nunca movimenta dinheiro (pix, transferência, boleto): isso é sempre por fora.",
      ].join("\n"),
    },
  );
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [
      ...tools.map((t) => ({
        name: t.name,
        title: t.title,
        description: t.description,
        inputSchema: t.inputSchema,
        annotations: {
          title: t.title,
          readOnlyHint: t.readOnly,
          destructiveHint: false,
          idempotentHint: t.readOnly,
          openWorldHint: false,
        },
      })),
      ...(canWrite
        ? [
            {
              name: CONFIRM_TOOL,
              title: "Confirmar ação",
              description:
                "Executa uma escrita que outra ferramenta preparou, com o token_de_confirmacao que ela devolveu. Só chame depois de mostrar a prévia e a pessoa dizer \"sim\" explicitamente. O token vale uma vez, por 10 minutos.",
              inputSchema: {
                type: "object" as const,
                properties: { token: { type: "string", description: "O token_de_confirmacao da prévia" } },
                required: ["token"],
              },
              annotations: { title: "Confirmar ação", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
            },
          ]
        : []),
    ],
  }));
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    if (request.params.name === CONFIRM_TOOL) {
      const token = (request.params.arguments as { token?: unknown } | undefined)?.token;
      if (!canWrite || typeof token !== "string" || !token) {
        const text = canWrite ? "Informe o token_de_confirmacao." : `Sem permissão para a ferramenta "${CONFIRM_TOOL}".`;
        await container.aiPermissions.audit({
          channel: "mcp", method: "action.confirm", userId: user.id, clientId: principal.clientId,
          grantId: principal.grantId, ...meta, input: { token: token ? "***" : null }, ok: false, error: text,
        });
        return { content: [{ type: "text" as const, text }], isError: true };
      }
      try {
        const done = await confirmAction(
          { token },
          { channel: "mcp", userId: user.id, clientId: principal.clientId, allowed },
          { grantId: principal.grantId, ...meta },
        );
        const text = JSON.stringify({ feito: true, acao: done.summary, resultado: done.result });
        return { content: [{ type: "text" as const, text }], isError: false };
      } catch (error) {
        // confirmAction already audited the refusal.
        const text = isDomainError(error) ? error.message : "Falha ao confirmar.";
        if (!isDomainError(error)) console.error("[mcp] confirmar_acao", error);
        return { content: [{ type: "text" as const, text }], isError: true };
      }
    }
    const outcome = await runAiTool(
      request.params.name,
      request.params.arguments ?? {},
      { channel: "mcp", userId: user.id, clientId: principal.clientId },
      allowed,
      { grantId: principal.grantId, ...meta },
    );
    // Images a tool hands over (a refund's receipts, the odometer photo) go as
    // MCP image content: the client SEES them, nobody sends them again.
    // The text of a Word file goes as text.
    const files = outcome.files ?? [];
    const images = files
      .filter((f) => f.mediaType.startsWith("image/"))
      .map((f) => ({ type: "image" as const, data: f.data.toString("base64"), mimeType: f.mediaType }));
    const texts = files
      .filter((f) => f.mediaType === "text/plain")
      .map((f) => ({ type: "text" as const, text: textAttachmentBlock(f) }));
    return { content: [{ type: "text" as const, text: outcome.content }, ...images, ...texts], isError: !outcome.ok };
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
