import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { OAuthService } from "./oauth.service";
import type { OAuthRepository } from "./oauth.repository";

/** Only what the service-app secret needs, in memory (same rules as the Prisma repo). */
function setup() {
  const row = { id: "svc", kind: "service", blocked: false, secret: "s0" as string | null, previous: null as string | null, previousUntil: 0 };
  const repo = {
    async findClient(id: string) {
      return id === row.id ? { id, kind: row.kind, blocked: row.blocked } : null;
    },
    async setClientSecret(_id: string, secret: string, keepPreviousUntil?: Date) {
      row.previous = keepPreviousUntil ? row.secret : null;
      row.previousUntil = keepPreviousUntil ? keepPreviousUntil.getTime() : 0;
      row.secret = secret;
    },
    async findServiceSecret() {
      const valid = row.previous && row.previousUntil > Date.now();
      return { client: { id: row.id, blocked: row.blocked }, secret: row.secret as string, previous: valid ? row.previous : null };
    },
    async dropPreviousSecret() {
      row.previous = null;
    },
    async touchClient() {},
  } as unknown as OAuthRepository;
  return { service: new OAuthService(repo), row };
}

const secretOf = (token: string) => token.slice(token.indexOf(".") + 1);

describe("troca do segredo do aplicativo de serviço", () => {
  it("sem carência, o anterior para na hora (token vazado)", async () => {
    const { service } = setup();
    const token = await service.rotateServiceSecret("svc");
    assert.deepEqual(await service.serviceSecrets("svc"), { current: secretOf(token), previous: null });
  });

  it("com carência, os dois valem até a ponte confirmar com o novo", async () => {
    const { service } = setup();
    const token = await service.rotateServiceSecret("svc", 60_000);
    assert.deepEqual(await service.serviceSecrets("svc"), { current: secretOf(token), previous: "s0" });
    await service.confirmServiceSecret("svc");
    assert.deepEqual(await service.serviceSecrets("svc"), { current: secretOf(token), previous: null });
  });

  it("anterior vencido não vale mais", async () => {
    const { service, row } = setup();
    await service.rotateServiceSecret("svc", 60_000);
    row.previousUntil = Date.now() - 1;
    assert.equal((await service.serviceSecrets("svc"))?.previous, null);
  });
});
