import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type IdempotencyStore, idempotent } from "./api-idempotency";

/** The Postgres table, in memory: same claim/expiry rules, shareable by two "instances". */
function memoryStore() {
  const rows = new Map<string, { expiresAt: number; done: { status: number; body: string; contentType: string | null } | null }>();
  const store: IdempotencyStore = {
    async claim(key, expiresAt) {
      const row = rows.get(key);
      if (row && row.expiresAt > Date.now()) return false;
      rows.set(key, { expiresAt: expiresAt.getTime(), done: null });
      return true;
    },
    async read(key) {
      const row = rows.get(key);
      if (!row || row.expiresAt <= Date.now()) return { done: null, live: false };
      return { done: row.done, live: true };
    },
    async store(key, response, expiresAt) {
      rows.set(key, { expiresAt: expiresAt.getTime(), done: response });
    },
    async release(key) {
      rows.delete(key);
    },
  };
  return { store, rows };
}

const req = (key?: string) =>
  new Request("http://x/api/v1/charges", { method: "POST", headers: key ? { "idempotency-key": key } : {} });
const onError = (e: unknown) => new Response(JSON.stringify({ error: String((e as Error).message) }), { status: 500 });

describe("Idempotency-Key no banco", () => {
  it("a mesma chave roda uma vez e repete a resposta (inclusive depois de um restart)", async () => {
    const { store } = memoryStore();
    let runs = 0;
    const handler = async () => {
      runs++;
      return Response.json({ id: "p1" }, { status: 201 });
    };
    const first = await idempotent(req("chave-123456"), "u1", handler, onError, store);
    const again = await idempotent(req("chave-123456"), "u1", handler, onError, store);
    assert.equal(runs, 1);
    assert.equal(first.status, 201);
    assert.equal(again.status, 201);
    assert.equal(again.headers.get("Idempotency-Replayed"), "true");
    assert.deepEqual(await again.json(), { id: "p1" });
  });

  it("um pedido repetido enquanto o primeiro roda espera por ele", async () => {
    const { store } = memoryStore();
    let release!: () => void;
    let runs = 0;
    const slow = async () => {
      runs++;
      await new Promise<void>((r) => (release = r));
      return Response.json({ ok: 1 }, { status: 201 });
    };
    const a = idempotent(req("chave-abcdefg"), "u1", slow, onError, store);
    await new Promise((r) => setTimeout(r, 5));
    const b = idempotent(req("chave-abcdefg"), "u1", slow, onError, store, { pollMs: 5 });
    release();
    const [ra, rb] = await Promise.all([a, b]);
    assert.equal(runs, 1);
    assert.equal(ra.status, 201);
    assert.equal(rb.status, 201);
  });

  it("erro não fica guardado: corrigir e repetir com a mesma chave roda de novo", async () => {
    const { store, rows } = memoryStore();
    let runs = 0;
    const failing = async () => {
      runs++;
      return Response.json({ error: { code: "VALIDATION_ERROR" } }, { status: 422 });
    };
    await idempotent(req("chave-erro-01"), "u1", failing, onError, store);
    assert.equal(rows.size, 0);
    await idempotent(req("chave-erro-01"), "u1", failing, onError, store);
    assert.equal(runs, 2);
  });

  it("chave presa em andamento além da espera responde 409, sem rodar de novo", async () => {
    const { store, rows } = memoryStore();
    rows.set("idem:u1:POST:/api/v1/charges:chave-presa-1", { expiresAt: Date.now() + 60_000, done: null });
    let runs = 0;
    const res = await idempotent(
      req("chave-presa-1"),
      "u1",
      async () => {
        runs++;
        return new Response(null, { status: 204 });
      },
      (e) => new Response(null, { status: (e as { httpStatus: number }).httpStatus }),
      store,
      { waitMs: 20, pollMs: 5 },
    );
    assert.equal(res.status, 409);
    assert.equal(runs, 0);
  });

  it("sem cabeçalho, roda normalmente", async () => {
    const { store, rows } = memoryStore();
    const res = await idempotent(req(), "u1", async () => new Response("x"), onError, store);
    assert.equal(await res.text(), "x");
    assert.equal(rows.size, 0);
  });
});
