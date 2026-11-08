/**
 * `Idempotency-Key` for v1 writes that create money records (charge, payment,
 * invoice): a double click or a retry after a timeout must not bill twice.
 *
 * In-process (Map on `globalThis`, like the rate limiter — single process on
 * Railway, survives the module graphs, not a restart). Scope: staff id + route
 * + key. A second request with the key while the first runs WAITS for it and
 * gets the same response. Cached for 24h: success (2xx) and NOT_RECORDED (the
 * provider has it — re-running would bill again). Every other error is NOT
 * cached, so fixing the input and retrying with the same key just works.
 */

interface Stored {
  status: number;
  body: string;
  contentType: string | null;
}

interface Entry {
  promise: Promise<Stored>;
  expiresAt: number;
}

const TTL_MS = 24 * 60 * 60 * 1000;
const KEY_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;

const g = globalThis as unknown as { __plIdempotency?: Map<string, Entry> };
const store = (g.__plIdempotency ??= new Map<string, Entry>());

function sweep(now: number): void {
  if (store.size < 1000) return;
  for (const [k, e] of store) if (e.expiresAt <= now) store.delete(k);
}

function toResponse(s: Stored, replayed: boolean): Response {
  const headers = new Headers();
  if (s.contentType) headers.set("content-type", s.contentType);
  if (replayed) headers.set("Idempotency-Replayed", "true");
  return new Response(s.status === 204 ? null : s.body, { status: s.status, headers });
}

const keepable = (s: Stored) =>
  (s.status >= 200 && s.status < 300) || s.body.includes('"NOT_RECORDED"');

/**
 * Runs `handler` once per (actor, route, Idempotency-Key). No header → runs
 * normally. Thrown errors propagate (apiRoute maps them) and aren't cached;
 * a NOT_RECORDED is turned into a response here so it can be.
 */
export async function idempotent(
  req: Request,
  actorId: string,
  handler: () => Promise<Response>,
  onError: (error: unknown) => Response,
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

  const now = Date.now();
  sweep(now);
  const scope = `${actorId}:${req.method}:${new URL(req.url).pathname}:${key}`;
  const existing = store.get(scope);
  if (existing && existing.expiresAt > now) {
    return toResponse(await existing.promise, true);
  }

  const promise = (async (): Promise<Stored> => {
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
  store.set(scope, { promise, expiresAt: now + TTL_MS });

  const stored = await promise;
  if (!keepable(stored)) store.delete(scope);
  return toResponse(stored, false);
}
