import type { LeadSignal } from "./lead-signal.entity";
import {
  IP_BLOCK_DAYS,
  type PublicBlock,
  type PublicBlockKind,
  type PublicBlockRepository,
  type PublicVisitorKeys,
} from "./public-block.entity";

const DAY_MS = 24 * 60 * 60 * 1000;

/** The block keys a set of signals carries (deduplicated). Pure. */
export function blockKeysOf(signals: LeadSignal[]): { kind: PublicBlockKind; value: string }[] {
  const seen = new Set<string>();
  const keys: { kind: PublicBlockKind; value: string }[] = [];
  const add = (kind: PublicBlockKind, value: string | null) => {
    const v = value?.trim();
    if (!v || v === "unknown") return;
    const id = `${kind}:${v}`;
    if (seen.has(id)) return;
    seen.add(id);
    keys.push({ kind, value: v });
  };
  for (const s of signals) {
    add("IP", s.ip);
    add("VISITOR", s.visitorId);
  }
  return keys;
}

export class PublicBlockService {
  constructor(
    private readonly blocks: PublicBlockRepository,
    private readonly signalsOf: (leadIds: string[]) => Promise<LeadSignal[]>,
  ) {}

  /** Is this visitor blocked? Fails OPEN: a DB hiccup never stops a real lead. */
  async isBlocked(keys: PublicVisitorKeys, now = new Date()): Promise<boolean> {
    const wanted: { kind: PublicBlockKind; value: string }[] = [];
    if (keys.ip) wanted.push({ kind: "IP", value: keys.ip });
    if (keys.visitorId) wanted.push({ kind: "VISITOR", value: keys.visitorId });
    if (!wanted.length) return false;
    try {
      return (await this.blocks.findActive(wanted, now)).length > 0;
    } catch (error) {
      console.warn("[public-block] não conferiu o bloqueio", error);
      return false;
    }
  }

  /** Active blocks touching these signals (what the lead's sheet shows). */
  activeFor(signals: LeadSignal[], now = new Date()): Promise<PublicBlock[]> {
    const keys = blockKeysOf(signals);
    return keys.length ? this.blocks.findActive(keys, now) : Promise.resolve([]);
  }

  listActive(now = new Date()): Promise<PublicBlock[]> {
    return this.blocks.listActive(now);
  }

  /**
   * Blocks the IPs and browser ids seen on these leads' public submissions.
   * The leads themselves are untouched (they stay as history). Already-active
   * keys are skipped, so blocking twice is harmless. Returns what was created.
   */
  async blockLeads(
    leadIds: string[],
    opts: { sourceLeadId: string; reason: string | null; userId: string | null },
    now = new Date(),
  ): Promise<PublicBlock[]> {
    const keys = blockKeysOf(await this.signalsOf(leadIds));
    if (!keys.length) return [];
    const active = await this.blocks.findActive(keys, now);
    const taken = new Set(active.map((b) => `${b.kind}:${b.value}`));
    const created: PublicBlock[] = [];
    for (const key of keys) {
      if (taken.has(`${key.kind}:${key.value}`)) continue;
      created.push(
        await this.blocks.create({
          ...key,
          reason: opts.reason?.trim() || null,
          sourceLeadId: opts.sourceLeadId,
          createdByUserId: opts.userId,
          expiresAt: key.kind === "IP" ? new Date(now.getTime() + IP_BLOCK_DAYS * DAY_MS) : null,
        }),
      );
    }
    return created;
  }

  /** Lifts these blocks (kept as history, with who and when). */
  revoke(ids: string[], userId: string | null, now = new Date()): Promise<number> {
    return ids.length ? this.blocks.revoke(ids, userId, now) : Promise.resolve(0);
  }
}
