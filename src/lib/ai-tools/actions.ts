import { createHash, randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";
import type { AiChannel, AiToolContext } from "@/core/ai-tools/ai-tool.entity";
import { ValidationError, isDomainError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { aiToolByName } from "./catalog";
import type { AiToolRequestMeta } from "./runner";
import { mayDecideFor } from "./whatsapp-surface";
import type { AiProposalForm, AiWriteProposal, AiWriteTool } from "./shared";

/** Long enough to read and say "sim"; short enough not to linger. */
const ACTION_TTL_MS = 10 * 60 * 1000;

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const json = (value: unknown) => JSON.parse(JSON.stringify(value ?? null)) as Prisma.InputJsonValue;

/** A proposed write, as the chat shows it (and the MCP preview). */
export interface AiPendingActionView {
  id: string;
  tool: string;
  summary: string;
  details: Record<string, unknown>;
  expiresAt: Date;
  /** "Preencher na tela" (chat only). */
  form?: AiProposalForm;
}

/**
 * Stores what a write tool WOULD do; nothing runs. Chat: the screen confirms
 * by id (bound to the person). MCP: a one-time token, of which only the hash
 * is kept, bound to the person AND the authorization that asked.
 */
export async function proposeAction(
  tool: AiWriteTool,
  input: unknown,
  proposal: AiWriteProposal,
  ctx: AiToolContext,
  meta: AiToolRequestMeta,
): Promise<{ action: AiPendingActionView; token: string | null }> {
  const token = ctx.channel === "mcp" ? randomBytes(32).toString("base64url") : null;
  // WhatsApp: proposing again ("pronto, monta o registro") replaces this
  // person's open proposal of the same tool in the same chat — two equal
  // pending actions could both be approved by mistake.
  if (ctx.surface === "whatsapp") {
    await prisma.aiPendingAction.updateMany({
      where: {
        status: "PENDING",
        tool: tool.name,
        userId: ctx.userId,
        clientId: ctx.clientId,
        conversationKey: ctx.conversationKey ?? null,
      },
      data: { status: "CANCELLED", decidedAt: new Date(), error: "substituída por uma proposta nova" },
    });
  }
  const row = await prisma.aiPendingAction.create({
    data: {
      channel: ctx.channel,
      tool: tool.name,
      userId: ctx.userId,
      clientId: ctx.clientId,
      grantId: meta.grantId ?? null,
      tokenHash: token ? hashToken(token) : null,
      input: json(input),
      payload: json(proposal.payload),
      summary: proposal.summary,
      details: json(proposal.details),
      expiresAt: new Date(Date.now() + ACTION_TTL_MS),
      conversationKey: ctx.conversationKey ?? null,
    },
  });
  return {
    action: {
      id: row.id,
      tool: row.tool,
      summary: row.summary,
      details: proposal.details,
      expiresAt: row.expiresAt,
      ...(proposal.form && ctx.channel === "chat" ? { form: proposal.form } : {}),
    },
    token,
  };
}

/**
 * "Preencher na tela" asked AFTER the proposal ("faz no formulário", "quero
 * preencher eu"): the proposal came in an earlier answer, without the form, and
 * this answer proposes nothing new — so the button never showed, while the AI
 * said it had. The person's latest live proposal in the system's chat comes
 * back with its form (same id: confirming either card runs it once). The form
 * is rebuilt from the stored input (it's never stored). Null = nothing to offer.
 */
export async function pendingWithForm(ctx: AiToolContext): Promise<AiPendingActionView | null> {
  if (ctx.channel !== "chat" || ctx.surface === "whatsapp") return null;
  const rows = await prisma.aiPendingAction.findMany({
    where: {
      channel: "chat",
      status: "PENDING",
      expiresAt: { gt: new Date() },
      userId: ctx.userId,
      clientId: ctx.clientId,
      conversationKey: null,
    },
    orderBy: { createdAt: "desc" },
    take: 5,
  });
  for (const row of rows) {
    const tool = aiToolByName(row.tool);
    if (tool?.kind !== "write") continue;
    try {
      const proposal = await tool.prepare(row.input, ctx);
      if (!proposal.form) continue;
      return {
        id: row.id,
        tool: row.tool,
        summary: row.summary,
        details: row.details as Record<string, unknown>,
        expiresAt: row.expiresAt,
        form: proposal.form,
      };
    } catch (error) {
      // The data changed meanwhile (e.g. the CPF is now taken): no form to offer.
      if (!isDomainError(error)) console.warn("[ai] pendingWithForm:", (error as Error).message);
    }
  }
  return null;
}

export interface AiActionCaller {
  channel: AiChannel;
  userId: string;
  clientId: string | null;
  /** The person's tools right now: a tool taken away in between is refused. */
  allowed: ReadonlySet<string>;
}

/**
 * WhatsApp group: someone of the team deciding an action another person asked
 * for in that same group ("pode, eu confirmo pelo Jhonathan").
 */
export interface OnBehalfOf {
  conversationKey: string;
  approverRole: string;
}

/**
 * Is the caller the one who asked, or allowed to decide for them? Allowed only
 * in the group where it was asked, at the same level or above, and the
 * requester must still hold the tool (the action runs as them).
 */
async function decider(
  row: { userId: string; tool: string; conversationKey: string | null; channel: string },
  callerId: string,
  onBehalf: OnBehalfOf | undefined,
): Promise<{ ok: true; requester: { id: string; name: string } | null } | { ok: false; message: string }> {
  if (row.userId === callerId) return { ok: true, requester: null };
  if (!onBehalf || !row.conversationKey || row.conversationKey !== onBehalf.conversationKey) {
    return { ok: false, message: "Ação não encontrada." };
  }
  const requester = await prisma.user.findUnique({ where: { id: row.userId }, select: { id: true, name: true, role: true } });
  if (!requester) return { ok: false, message: "Ação não encontrada." };
  const same = row.conversationKey === onBehalf.conversationKey;
  if (!mayDecideFor({ id: callerId, role: onBehalf.approverRole }, requester, same)) {
    return { ok: false, message: `Só quem pediu (${requester.name}) ou alguém de nível igual ou acima pode decidir esta ação.` };
  }
  const theirs = await container.aiPermissions.effectiveTools(requester.id, requester.role, row.channel as AiChannel);
  if (!theirs.some((t) => t.name === row.tool)) {
    return { ok: false, message: `${requester.name} não tem mais a ferramenta "${row.tool}" liberada.` };
  }
  return { ok: true, requester: { id: requester.id, name: requester.name } };
}

/**
 * Runs a pending action once the person confirmed. Only the person who asked
 * (and, on MCP, the same authorization), only while PENDING and not expired,
 * only with the tool still granted. Taken atomically (PENDING → RUNNING), so a
 * double click or a replayed token runs it at most once. Audited either way.
 */
export async function confirmAction(
  ref: { id: string } | { token: string },
  caller: AiActionCaller,
  meta: AiToolRequestMeta,
  /**
   * The person, logged in to the system as themselves, confirms on the
   * "Ações da IA" screen an action they asked for through ANOTHER channel
   * (e.g. the MCP): the channel/authorization match is replaced by the login.
   * Still only who asked, once, unexpired, tool still granted on that channel.
   */
  opts: { fromScreen?: boolean; onBehalf?: OnBehalfOf } = {},
): Promise<{ id: string; tool: string; summary: string; result: unknown; requestedBy?: string }> {
  const started = Date.now();
  const where = "id" in ref ? { id: ref.id } : { tokenHash: hashToken(ref.token) };
  const row = await prisma.aiPendingAction.findUnique({ where });
  const fail = async (message: string, actionId: string | null = row?.id ?? null): Promise<never> => {
    await container.aiPermissions.audit({
      channel: caller.channel, method: "action.confirm", tool: row?.tool ?? null, userId: caller.userId,
      clientId: caller.clientId, grantId: meta.grantId ?? null, ip: meta.ip ?? null, userAgent: meta.userAgent ?? null,
      input: { actionId }, ok: false, error: message, durationMs: Date.now() - started,
    });
    throw new ValidationError(message);
  };

  if (
    !row ||
    row.channel !== caller.channel ||
    (caller.channel === "mcp" && !opts.fromScreen && row.grantId !== (meta.grantId ?? null))
  ) {
    return fail("Ação não encontrada.", null);
  }
  const who = await decider(row, caller.userId, opts.onBehalf);
  if (!who.ok) return fail(who.message, who.message === "Ação não encontrada." ? null : row.id);
  if (row.status !== "PENDING") return fail("Esta ação já foi decidida.");
  if (row.expiresAt <= new Date()) {
    await prisma.aiPendingAction.updateMany({ where: { id: row.id, status: "PENDING" }, data: { status: "CANCELLED", error: "expirada" } });
    return fail("A ação expirou. Peça de novo.");
  }
  const tool = (await import("./catalog")).aiToolByName(row.tool);
  if (!tool || tool.kind !== "write" || !caller.allowed.has(row.tool) || !tool.channels.includes(caller.channel)) {
    return fail(`Sem permissão para a ferramenta "${row.tool}".`);
  }
  const taken = await prisma.aiPendingAction.updateMany({
    where: { id: row.id, status: "PENDING" },
    data: { status: "RUNNING", decidedAt: new Date(), decidedByUserId: caller.userId },
  });
  if (taken.count !== 1) return fail("Esta ação já foi decidida.");

  // On someone's behalf, it runs as who asked (the record is theirs); who approved goes to the audit.
  const ctx: AiToolContext = { channel: caller.channel, userId: row.userId, clientId: caller.clientId };
  let result: unknown = null;
  let error: string | null = null;
  try {
    result = await tool.execute(row.payload, ctx);
  } catch (e) {
    error = isDomainError(e) ? e.message : "Falha ao executar a ação.";
    if (!isDomainError(e)) console.error(`[ai-actions] ${row.tool}`, e);
  }
  await prisma.aiPendingAction.update({
    where: { id: row.id },
    data: error ? { status: "FAILED", error } : { status: "DONE", result: json(result) },
  });
  await container.aiPermissions.audit({
    channel: caller.channel, method: "action.confirm", tool: row.tool, userId: caller.userId,
    clientId: caller.clientId, grantId: meta.grantId ?? null, ip: meta.ip ?? null, userAgent: meta.userAgent ?? null,
    input: {
      actionId: row.id,
      summary: row.summary,
      payload: row.payload,
      ...(opts.fromScreen ? { confirmadaNaTela: true } : {}),
      ...(who.requester ? { pedidaPor: who.requester.id, aprovadaNoLugarDe: who.requester.name } : {}),
    },
    output: error ? null : result,
    ok: !error, error, durationMs: Date.now() - started,
  });
  if (error) throw new ValidationError(error);
  return {
    id: row.id,
    tool: row.tool,
    summary: row.summary,
    result,
    ...(who.requester ? { requestedBy: who.requester.name } : {}),
  };
}

/** "Cancelar" on the chat: the action is dropped (only by who asked). Audited. */
export async function cancelAction(
  id: string,
  userId: string,
  meta: AiToolRequestMeta,
  onBehalf?: OnBehalfOf,
): Promise<void> {
  const row = await prisma.aiPendingAction.findUnique({ where: { id } });
  if (!row) throw new ValidationError("Ação não encontrada.");
  const who = await decider(row, userId, onBehalf);
  if (!who.ok) throw new ValidationError(who.message);
  const done = await prisma.aiPendingAction.updateMany({
    where: { id, status: "PENDING" },
    data: { status: "CANCELLED", decidedAt: new Date(), decidedByUserId: userId },
  });
  await container.aiPermissions.audit({
    channel: row.channel as AiChannel, method: "action.cancel", tool: row.tool, userId,
    clientId: row.clientId, ip: meta.ip ?? null, userAgent: meta.userAgent ?? null,
    input: { actionId: id, summary: row.summary, ...(who.requester ? { pedidaPor: who.requester.id, recusadaNoLugarDe: who.requester.name } : {}) },
    ok: done.count === 1,
    error: done.count === 1 ? null : "Esta ação já foi decidida.",
  });
  if (done.count !== 1) throw new ValidationError("Esta ação já foi decidida.");
}

/**
 * The person saved the proposal through the system's form ("Preencher na
 * tela"): the action is taken (it can't be confirmed again) and the tool
 * finishes what the form doesn't do for the record it created. Only who
 * asked, only while pending. Audited as `action.fulfilled`.
 */
export async function fulfillAction(
  id: string,
  recordId: string,
  caller: AiActionCaller,
  meta: AiToolRequestMeta,
): Promise<{ id: string; tool: string; summary: string; result: unknown }> {
  const started = Date.now();
  const row = await prisma.aiPendingAction.findUnique({ where: { id } });
  if (!row || row.userId !== caller.userId || row.channel !== caller.channel) {
    throw new ValidationError("Ação não encontrada.");
  }
  const taken = await prisma.aiPendingAction.updateMany({
    where: { id, status: "PENDING" },
    data: { status: "RUNNING", decidedAt: new Date() },
  });
  if (taken.count !== 1) throw new ValidationError("Esta ação já foi decidida.");
  const tool = (await import("./catalog")).aiToolByName(row.tool);
  const ctx: AiToolContext = { channel: caller.channel, userId: caller.userId, clientId: caller.clientId };
  let result: unknown = { feito_pela_tela: true, registro_id: recordId };
  let error: string | null = null;
  try {
    if (tool?.kind === "write" && tool.fulfill) {
      result = { ...(result as object), ...((await tool.fulfill(row.payload, recordId, ctx)) as object) };
    }
  } catch (e) {
    error = isDomainError(e) ? e.message : "Falha ao concluir a ação.";
    if (!isDomainError(e)) console.error(`[ai-actions] fulfill ${row.tool}`, e);
  }
  await prisma.aiPendingAction.update({
    where: { id },
    data: error ? { status: "FAILED", error } : { status: "DONE", result: json(result) },
  });
  await container.aiPermissions.audit({
    channel: caller.channel, method: "action.fulfilled", tool: row.tool, userId: caller.userId,
    clientId: caller.clientId, ip: meta.ip ?? null, userAgent: meta.userAgent ?? null,
    input: { actionId: id, recordId, summary: row.summary }, output: error ? null : result,
    ok: !error, error, durationMs: Date.now() - started,
  });
  if (error) throw new ValidationError(error);
  return { id, tool: row.tool, summary: row.summary, result };
}
