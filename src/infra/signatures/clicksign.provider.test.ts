import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { SendForSignatureInput } from "@/core/ports/signature-provider.port";
import { ClicksignApiError, ClicksignProvider, isNotDraftRefusal } from "./clicksign.provider";

// Never talks to the real API: `fetch` is replaced by a scripted fake.
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

type Reply = { status: number; body?: unknown };
function script(route: (method: string, path: string) => Reply) {
  const calls: string[] = [];
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const path = new URL(url).pathname;
    calls.push(`${method} ${path}`);
    const reply = route(method, path);
    const text = reply.body === undefined ? "" : JSON.stringify(reply.body);
    return new Response(text || null, { status: reply.status });
  }) as typeof fetch;
  return calls;
}

const provider = new ClicksignProvider(async () => ({
  apiUrl: "https://sandbox.example",
  apiToken: "t",
  webhookSecret: "s",
}));

const input: SendForSignatureInput = {
  documentName: "Contrato",
  pdf: Buffer.from("%PDF"),
  signers: [
    {
      name: "Fulano",
      email: "Fulano@Example.com",
      order: 1,
      role: "lessee",
      notify: "email",
      auth: "email",
    },
  ],
  existingEnvelopeId: "env-old",
};

describe("Clicksign: envelope de tentativa anterior", () => {
  it("envelope já ativo é recuperado — nunca cria um segundo", async () => {
    const calls = script((method, path) => {
      if (method === "GET" && path === "/api/v3/envelopes/env-old") {
        return { status: 200, body: { data: { id: "env-old", attributes: { status: "running" } } } };
      }
      if (path.endsWith("/documents")) {
        return { status: 200, body: { data: [{ id: "d1", attributes: { filename: "Contrato.pdf" } }] } };
      }
      if (path.endsWith("/signers")) {
        return { status: 200, body: { data: [{ id: "s1", attributes: { email: "fulano@example.com" } }] } };
      }
      return { status: 204 };
    });

    const result = await provider.send(input);
    assert.deepEqual(result, {
      externalId: "env-old",
      documentExternalId: "d1",
      signerExternalIds: ["s1"],
    });
    assert.ok(!calls.includes("POST /api/v3/envelopes"), "não pode criar outro envelope");
    assert.ok(calls.includes("POST /api/v3/envelopes/env-old/signers/s1/notifications"));
  });

  it("envelope ainda em rascunho (montagem pela metade) é apagado e refeito", async () => {
    let created: string | undefined;
    const calls = script((method, path) => {
      if (method === "GET" && path === "/api/v3/envelopes/env-old") {
        return { status: 200, body: { data: { id: "env-old", attributes: { status: "draft" } } } };
      }
      if (method === "POST" && path === "/api/v3/envelopes") {
        return { status: 201, body: { data: { id: "env-new" } } };
      }
      if (method === "POST" && path.endsWith("/documents")) return { status: 201, body: { data: { id: "d2" } } };
      if (method === "POST" && path.endsWith("/signers")) return { status: 201, body: { data: { id: "s2" } } };
      return { status: 204 };
    });

    const result = await provider.send({
      ...input,
      onEnvelopeCreated: async (id) => {
        created = id;
      },
    });
    assert.equal(result.externalId, "env-new");
    assert.equal(created, "env-new");
    assert.ok(calls.indexOf("DELETE /api/v3/envelopes/env-old") < calls.indexOf("POST /api/v3/envelopes"));
  });

  it("envelope sumido (404) segue para um novo", async () => {
    script((method, path) => {
      if (method === "GET") return { status: 404, body: { errors: [{ code: "not_found", detail: "x" }] } };
      if (path === "/api/v3/envelopes") return { status: 201, body: { data: { id: "env-new" } } };
      if (path.endsWith("/documents")) return { status: 201, body: { data: { id: "d2" } } };
      if (path.endsWith("/signers")) return { status: 201, body: { data: { id: "s2" } } };
      return { status: 204 };
    });
    assert.equal((await provider.send(input)).externalId, "env-new");
  });

  it("envelope já fechado/cancelado vira erro claro, sem criar outro", async () => {
    const calls = script(() => ({
      status: 200,
      body: { data: { id: "env-old", attributes: { status: "canceled" } } },
    }));
    await assert.rejects(provider.send(input), /tentativa anterior/);
    assert.ok(!calls.includes("POST /api/v3/envelopes"));
  });
});

describe("Clicksign: cancelar envelope", () => {
  it("403 de 'não está em draft' → removed:false", async () => {
    script(() => ({
      status: 403,
      body: { errors: [{ code: "forbidden", status: "403", detail: "envelope não está com status draft" }] },
    }));
    assert.deepEqual(await provider.cancelEnvelope("env"), { removed: false });
  });

  it("403 por falta de permissão do token NÃO vira 'cancele no painel'", async () => {
    script(() => ({
      status: 403,
      body: { errors: [{ code: "forbidden", detail: "Acesso negado" }] },
    }));
    await assert.rejects(provider.cancelEnvelope("env"), ClicksignApiError);
  });

  it("texto com 'draft' em outro status não conta", () => {
    const error = new ClicksignApiError(422, [{ detail: "status deve estar em: draft, running" }], "x");
    assert.equal(isNotDraftRefusal(error), false);
  });
});
