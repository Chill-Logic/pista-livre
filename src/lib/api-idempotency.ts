/**
 * `Idempotency-Key` for v1 writes that create money records (charge, payment,
 * invoice): a double click or a retry after a timeout must not bill twice.
 *
 * Kept in Postgres (`request_keys`), so it holds across restarts and between
 * instances. Scope: staff id + route + key. The first request claims the key
 * atomically; a second one with the same key WAITS for it and gets the same
 * response. Cached for 24h: success (2xx) and NOT_RECORDED (the provider has
 * it — re-running would bill again). Every other error releases the key, so
 * fixing the input and retrying with the same key just works. A claim whose
 * process died mid-request is taken over after `RUNNING_TTL_MS`.
 */
import {
  type StoredResponse,
  claimRequestKey,
  readRequestKey,
  releaseRequestKey,
  storeRequestKeyResponse,
} from "@/infra/http/request-keys";

export interface IdempotencyStore {
  claim(key: string, expiresAt: Date): Promise<boolean>;
  read(key: string): Promise<{ done: StoredResponse | null; live: boolean }>;
  store(key: string, response: StoredResponse, expiresAt: Date): Promise<void>;
  release(key: string): Promise<void>;
}

const dbStore: IdempotencyStore = {
  claim: (key, expiresAt) => claimRequestKey(key, "IDEMPOTENCY", expiresAt),
  read: readRequestKey,
  store: storeRequestKeyResponse,
  release: releaseRequestKey,
};

const TTL_MS = 24 * 60 * 60 * 1000;
/** How long a claim may stay "running" before another request may take it over. */
const RUNNING_TTL_MS = 10 * 60 * 1000;
/** How long a repeated request waits for the first one before answering 409. */
const WAIT_MS = 60_000;
const POLL_MS = 400;
const KEY_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;

/** Same process: a repeat waits on the promise itself (no polling). */
const g = globalThis as unknown as { __plIdempotencyRunning?: Map<string, Promise<StoredResponse>> };
const running = (g.__plIdempotencyRunning ??= new Map<string, Promise<StoredResponse>>());

function toResponse(s: StoredResponse, replayed: boolean): Response {
  const headers = new Headers();
  if (s.contentType) headers.set("content-type", s.contentType);
  if (replayed) headers.set("Idempotency-Replayed", "true");
  return new Response(s.status === 204 ? null : s.body, { status: s.status, headers });
}

export const keepableResponse = (s: StoredResponse) =>
  (s.status >= 200 && s.status < 300) || s.body.includes('"NOT_RECORDED"');

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Runs `handler` once per (actor, route, Idempotency-Key). No header → runs
 * normally. Thrown errors are mapped by `onError` and released (not cached);
 * a NOT_RECORDED is kept.
 */
export async function idempotent(
  req: Request,
  actorId: string,
  handler: () => Promise<Response>,
  onError: (error: unknown) => Response,
  store: IdempotencyStore = dbStore,
  timing: { waitMs?: number; pollMs?: number } = {},
): Promise<Response> {
  const key = req.headers.get("idempotency-key")?.trim();
  if (!key) return handler();
  if (!KEY_PATTERN.test(key)) {
    return onError(
      Object.assign(new Error("Idempotency-Key inválida (8–128 caracteres: letras, números, - e _)"), {
        code: "VALIDATION_ERROR",
        httpStatus: 422,
      }),
    );
  }
  const scope = `idem:${actorId}:${req.method}:${new URL(req.url).pathname}:${key}`;
  const local = running.get(scope);
  if (local) return toResponse(await local, true);

  const deadline = Date.now() + (timing.waitMs ?? WAIT_MS);
  for (;;) {
    if (await store.claim(scope, new Date(Date.now() + RUNNING_TTL_MS))) {
      const promise = (async (): Promise<StoredResponse> => {
        let res: Response;
        try {
          res = await handler();
        } catch (error) {
          res = onError(error);
        }
        return {
          status: res.status,
          body: res.status === 204 ? "" : await res.text(),
          contentType: res.headers.get("content-type"),
        };
      })();
      running.set(scope, promise);
      try {
        const stored = await promise;
        if (keepableResponse(stored)) await store.store(scope, stored, new Date(Date.now() + TTL_MS));
        else await store.release(scope);
        return toResponse(stored, false);
      } finally {
        running.delete(scope);
      }
    }
    const seen = await store.read(scope);
    if (seen.done) return toResponse(seen.done, true);
    // Released (the first one failed) or expired meanwhile: try to claim again.
    if (!seen.live) continue;
    if (Date.now() >= deadline) {
      return onError(
        Object.assign(new Error("Um pedido igual ainda está em andamento. Aguarde e confira antes de tentar de novo."), {
          code: "CONFLICT",
          httpStatus: 409,
        }),
      );
    }
    await sleep(timing.pollMs ?? POLL_MS);
  }
}
