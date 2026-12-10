import type { Prisma, PrismaClient } from "@prisma/client";
import { fieldCipher } from "@/infra/crypto/field-cipher";
import type {
  OAuthClient,
  OAuthClientView,
  OAuthGrant,
  OAuthGrantView,
} from "@/core/oauth/oauth.entity";
import type { OAuthRepository } from "@/core/oauth/oauth.repository";

type ClientRow = Prisma.OAuthClientGetPayload<Record<string, never>>;
type GrantRow = Prisma.OAuthGrantGetPayload<Record<string, never>>;

const toClient = (r: ClientRow): OAuthClient => ({
  id: r.id,
  name: r.name,
  redirectUris: r.redirectUris,
  blocked: r.blocked,
  kind: r.kind === "service" ? "service" : "oauth",
  createdAt: r.createdAt,
  lastUsedAt: r.lastUsedAt,
});

const toGrant = (r: GrantRow): OAuthGrant => ({
  id: r.id,
  clientId: r.clientId,
  userId: r.userId,
  scope: r.scope,
  createdAt: r.createdAt,
  lastUsedAt: r.lastUsedAt,
  revokedAt: r.revokedAt,
});

/** `lastUsedAt` at most once a minute: every MCP call would write otherwise. */
const TOUCH_EVERY_MS = 60_000;

export class PrismaOAuthRepository implements OAuthRepository {
  constructor(private readonly db: PrismaClient) {}

  async createClient(data: { name: string; redirectUris: string[] }): Promise<OAuthClient> {
    return toClient(await this.db.oAuthClient.create({ data }));
  }

  async createServiceClient(data: { name: string }): Promise<OAuthClient> {
    return toClient(await this.db.oAuthClient.create({ data: { ...data, kind: "service", redirectUris: [] } }));
  }

  async setClientSecret(id: string, secret: string, keepPreviousUntil?: Date): Promise<void> {
    await this.db.$transaction(async (tx) => {
      const row = await tx.oAuthClient.findUnique({ where: { id }, select: { secretCipher: true } });
      const keep = keepPreviousUntil && row?.secretCipher;
      await tx.oAuthClient.update({
        where: { id },
        data: {
          secretCipher: fieldCipher.encrypt(secret),
          previousSecretCipher: keep ? row.secretCipher : null,
          previousSecretExpiresAt: keep ? keepPreviousUntil : null,
        },
      });
    });
  }

  async findServiceSecret(
    id: string,
  ): Promise<{ client: OAuthClient; secret: string; previous: string | null } | null> {
    const row = await this.db.oAuthClient.findUnique({ where: { id } });
    if (!row || row.kind !== "service" || !row.secretCipher) return null;
    const previousValid =
      row.previousSecretCipher && row.previousSecretExpiresAt && row.previousSecretExpiresAt.getTime() > Date.now();
    return {
      client: toClient(row),
      secret: fieldCipher.decrypt(row.secretCipher),
      previous: previousValid ? fieldCipher.decrypt(row.previousSecretCipher as string) : null,
    };
  }

  async dropPreviousSecret(id: string): Promise<void> {
    await this.db.oAuthClient.updateMany({
      where: { id, previousSecretCipher: { not: null } },
      data: { previousSecretCipher: null, previousSecretExpiresAt: null },
    });
  }

  async findClient(id: string): Promise<OAuthClient | null> {
    const row = await this.db.oAuthClient.findUnique({ where: { id } });
    return row ? toClient(row) : null;
  }

  async setClientBlocked(id: string, blocked: boolean): Promise<void> {
    await this.db.oAuthClient.update({ where: { id }, data: { blocked } });
  }

  async touchClient(id: string): Promise<void> {
    await this.db.oAuthClient.updateMany({
      where: { id, OR: [{ lastUsedAt: null }, { lastUsedAt: { lt: new Date(Date.now() - TOUCH_EVERY_MS) } }] },
      data: { lastUsedAt: new Date() },
    });
  }

  async listClients(): Promise<OAuthClientView[]> {
    const rows = await this.db.oAuthClient.findMany({
      include: { grants: { orderBy: { createdAt: "desc" } } },
      orderBy: { createdAt: "desc" },
    });
    const names = await this.userNames(rows.flatMap((r) => r.grants.map((g) => g.userId)));
    return rows.map((r) => ({
      ...toClient(r),
      grants: r.grants.map((g) => ({
        ...toGrant(g),
        clientName: r.name,
        clientBlocked: r.blocked,
        userName: names.get(g.userId) ?? null,
      })),
    }));
  }

  async findActiveGrant(clientId: string, userId: string): Promise<OAuthGrant | null> {
    const row = await this.db.oAuthGrant.findFirst({
      where: { clientId, userId, revokedAt: null },
      orderBy: { createdAt: "desc" },
    });
    return row ? toGrant(row) : null;
  }

  async createGrant(data: { clientId: string; userId: string; scope: string }): Promise<OAuthGrant> {
    return toGrant(await this.db.oAuthGrant.create({ data }));
  }

  async findGrant(id: string): Promise<OAuthGrant | null> {
    const row = await this.db.oAuthGrant.findUnique({ where: { id } });
    return row ? toGrant(row) : null;
  }

  async listGrantsByUser(userId: string): Promise<OAuthGrantView[]> {
    const rows = await this.db.oAuthGrant.findMany({
      where: { userId },
      include: { client: true },
      orderBy: { createdAt: "desc" },
    });
    const names = await this.userNames([userId]);
    return rows.map((r) => ({
      ...toGrant(r),
      clientName: r.client.name,
      clientBlocked: r.client.blocked,
      userName: names.get(userId) ?? null,
    }));
  }

  async revokeGrant(id: string, byUserId: string | null): Promise<void> {
    const now = new Date();
    await this.db.$transaction([
      this.db.oAuthGrant.update({ where: { id }, data: { revokedAt: now, revokedByUserId: byUserId } }),
      this.db.oAuthToken.updateMany({ where: { grantId: id, revokedAt: null }, data: { revokedAt: now } }),
    ]);
  }

  async touchGrant(id: string): Promise<void> {
    await this.db.oAuthGrant.updateMany({
      where: { id, OR: [{ lastUsedAt: null }, { lastUsedAt: { lt: new Date(Date.now() - TOUCH_EVERY_MS) } }] },
      data: { lastUsedAt: new Date() },
    });
  }

  async createCode(data: {
    codeHash: string;
    grantId: string;
    redirectUri: string;
    codeChallenge: string;
    expiresAt: Date;
  }): Promise<void> {
    await this.db.oAuthCode.create({ data });
  }

  async consumeCode(codeHash: string) {
    const row = await this.db.oAuthCode.findUnique({ where: { codeHash } });
    if (!row) return null;
    // Atomic: only one exchange wins; the rest see it as a replay.
    const claimed = await this.db.oAuthCode.updateMany({
      where: { id: row.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    return {
      grantId: row.grantId,
      redirectUri: row.redirectUri,
      codeChallenge: row.codeChallenge,
      expiresAt: row.expiresAt,
      alreadyUsed: claimed.count === 0,
    };
  }

  async createTokens(data: {
    grantId: string;
    accessTokenHash: string;
    refreshTokenHash: string;
    accessExpiresAt: Date;
    refreshExpiresAt: Date;
  }): Promise<void> {
    await this.db.oAuthToken.create({ data });
  }

  async findTokenByAccess(hash: string) {
    return this.db.oAuthToken.findUnique({
      where: { accessTokenHash: hash },
      select: { id: true, grantId: true, accessExpiresAt: true, revokedAt: true },
    });
  }

  async findTokenByRefresh(hash: string) {
    return this.db.oAuthToken.findUnique({
      where: { refreshTokenHash: hash },
      select: { id: true, grantId: true, refreshExpiresAt: true, revokedAt: true },
    });
  }

  async revokeToken(id: string): Promise<void> {
    await this.db.oAuthToken.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  private async userNames(ids: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    const users = await this.db.user.findMany({ where: { id: { in: unique } }, select: { id: true, name: true } });
    return new Map(users.map((u) => [u.id, u.name]));
  }
}
