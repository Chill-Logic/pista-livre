import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { clientIp } from "./client-ip";

const h = (init: Record<string, string>) => new Headers(init);

describe("clientIp", () => {
  it("prefere o X-Real-IP que o Railway põe", () => {
    assert.equal(clientIp(h({ "x-real-ip": "147.90.89.226", "x-forwarded-for": "1.2.3.4, 147.90.89.226" })), "147.90.89.226");
  });
  it("sem X-Real-IP, usa o ÚLTIMO salto (o primeiro é o que o visitante mandou)", () => {
    assert.equal(clientIp(h({ "x-forwarded-for": "6.6.6.6, 147.90.89.226" })), "147.90.89.226");
  });
  it("nada usável = null", () => {
    assert.equal(clientIp(h({})), null);
    assert.equal(clientIp(h({ "x-forwarded-for": " , " })), null);
  });
});
