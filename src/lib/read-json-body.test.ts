import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readJsonBody } from "./read-json-body";

const req = (body?: string) => new Request("http://x/api", { method: "POST", body });

describe("readJsonBody", () => {
  it("corpo vazio vira {}", async () => {
    assert.deepEqual(await readJsonBody(req()), {});
    assert.deepEqual(await readJsonBody(req("  ")), {});
  });

  it("JSON válido passa", async () => {
    assert.deepEqual(await readJsonBody(req('{"a":1}')), { a: 1 });
  });

  it("JSON quebrado é 400 (antes virava {} calado)", async () => {
    await assert.rejects(readJsonBody(req("{a:")), (e: { code?: string; httpStatus?: number }) => e.code === "BAD_REQUEST" && e.httpStatus === 400);
  });
});
