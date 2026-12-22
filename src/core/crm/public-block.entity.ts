/**
 * Block on the public forms (quero alugar, questionário, pré-cadastro): the IP
 * or the browser id (visitorId) of whoever the team marked as a robot/attack.
 * A blocked visitor gets the SAME success answer and nothing is recorded — no
 * hint that it was caught. The device fingerprint (deviceHash) is never
 * blocked: two identical phones share it and the block would hit real people.
 */
export type PublicBlockKind = "IP" | "VISITOR";

export interface PublicBlock {
  id: string;
  kind: PublicBlockKind;
  value: string;
  reason: string | null;
  sourceLeadId: string | null;
  createdByUserId: string | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
}

/** IP blocks expire: a shared network (4G, office) changes hands. */
export const IP_BLOCK_DAYS = 90;

export function isBlockActive(block: PublicBlock, now = new Date()): boolean {
  if (block.revokedAt) return false;
  return !block.expiresAt || block.expiresAt.getTime() > now.getTime();
}

/** The keys a public request carries, as they are matched against blocks. */
export interface PublicVisitorKeys {
  ip: string | null;
  visitorId: string | null;
}

export interface CreatePublicBlockInput {
  kind: PublicBlockKind;
  value: string;
  reason: string | null;
  sourceLeadId: string | null;
  createdByUserId: string | null;
  expiresAt: Date | null;
}

export interface PublicBlockRepository {
  /** Active blocks (not revoked, not expired) matching any of the values. */
  findActive(keys: { kind: PublicBlockKind; value: string }[], now: Date): Promise<PublicBlock[]>;
  /** Every active block, newest first. */
  listActive(now: Date): Promise<PublicBlock[]>;
  create(input: CreatePublicBlockInput): Promise<PublicBlock>;
  revoke(ids: string[], userId: string | null, at: Date): Promise<number>;
}
