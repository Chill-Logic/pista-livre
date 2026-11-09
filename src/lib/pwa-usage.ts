import { prisma } from "@/infra/db/prisma";

/**
 * Uso do PWA. O SPA manda `X-Client-Mode: pwa` quando roda como app instalado
 * (display-mode standalone) e `browser` no navegador; ausente = browser.
 * Quem algum dia usou o app (ou clicou em "Instalar" no convite) não é mais
 * convidado.
 */
export type PwaKind = "user" | "customer";

export type PwaState = {
  firstUsedAt: string | null;
  lastUsedAt: string | null;
  installedAt: string | null;
  inviteDismissedAt: string | null;
};

const PWA_SELECT = {
  pwaFirstUsedAt: true,
  pwaLastUsedAt: true,
  pwaInstalledAt: true,
  pwaInviteDismissedAt: true,
} as const;

type PwaRow = {
  pwaFirstUsedAt: Date | null;
  pwaLastUsedAt: Date | null;
  pwaInstalledAt: Date | null;
  pwaInviteDismissedAt: Date | null;
};

function toState(row: PwaRow | null): PwaState {
  return {
    firstUsedAt: row?.pwaFirstUsedAt?.toISOString() ?? null,
    lastUsedAt: row?.pwaLastUsedAt?.toISOString() ?? null,
    installedAt: row?.pwaInstalledAt?.toISOString() ?? null,
    inviteDismissedAt: row?.pwaInviteDismissedAt?.toISOString() ?? null,
  };
}

/** The request came from the installed app (header, case-insensitive). */
export function isPwaRequest(req: Request): boolean {
  return req.headers.get("x-client-mode")?.trim().toLowerCase() === "pwa";
}

// Each kind's model. Users and customers have the same four columns and only
// those are touched here, so one delegate type serves both.
function model(kind: PwaKind): typeof prisma.user {
  return (kind === "user" ? prisma.user : prisma.customer) as unknown as typeof prisma.user;
}

/**
 * In-process stamps (globalThis, like the last-seen one): `first` = keys whose
 * first use is already stored (skip the query for good); `last` = when the
 * last use was written (5 min throttle, also enforced in the WHERE).
 */
const LAST_TTL_MS = 5 * 60 * 1000;
const store = ((globalThis as unknown as {
  __plPwaSeen?: { first: Set<string>; last: Map<string, number> };
}).__plPwaSeen ??= { first: new Set<string>(), last: new Map<string, number>() });

async function writeUsage(kind: PwaKind, id: string, key: string, now: Date) {
  const m = model(kind);
  if (!store.first.has(key)) {
    // First use: no throttle (the invite must stop at once), no-op if set.
    await m.updateMany({
      where: { id, pwaFirstUsedAt: null },
      data: { pwaFirstUsedAt: now },
    });
    store.first.add(key);
  }
  const last = store.last.get(key) ?? 0;
  if (last > now.getTime() - LAST_TTL_MS) return;
  store.last.set(key, now.getTime());
  const threshold = new Date(now.getTime() - LAST_TTL_MS);
  await m.updateMany({
    where: {
      id,
      OR: [{ pwaLastUsedAt: null }, { pwaLastUsedAt: { lt: threshold } }],
    },
    data: { pwaLastUsedAt: now },
  });
}

/** Fire-and-forget — a failed write never fails the request. */
export function touchPwaUsage(kind: PwaKind, id: string): void {
  const key = `${kind}:${id}`;
  writeUsage(kind, id, key, new Date()).catch((error: unknown) => {
    store.first.delete(key);
    console.warn("[api/v1] touchPwaUsage failed", error);
  });
}

export async function getPwaState(kind: PwaKind, id: string): Promise<PwaState> {
  const m = model(kind);
  return toState(await m.findUnique({ where: { id }, select: PWA_SELECT }));
}

/** "Agora não" in the invite: stamps now (the SPA decides when to ask again). */
export async function dismissPwaInvite(kind: PwaKind, id: string): Promise<PwaState> {
  const m = model(kind);
  return toState(
    await m.update({
      where: { id },
      data: { pwaInviteDismissedAt: new Date() },
      select: PWA_SELECT,
    }),
  );
}

/** "Instalar" in the invite: the first click counts (kept if already set). */
export async function markPwaInstalled(kind: PwaKind, id: string): Promise<PwaState> {
  const m = model(kind);
  await m.updateMany({
    where: { id, pwaInstalledAt: null },
    data: { pwaInstalledAt: new Date() },
  });
  return getPwaState(kind, id);
}
