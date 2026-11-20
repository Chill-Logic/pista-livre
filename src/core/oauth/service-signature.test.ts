import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatServiceToken,
  parseServiceToken,
  SIGNATURE_MAX_AGE_MS,
  signServiceRequest,
  verifyServiceSignature,
  type SignedParts,
} from "./service-signature";

const NOW = 1_795_200_000_000;
const parts: SignedParts = {
  timestamp: String(NOW),
  method: "POST",
  path: "/api/v1/ai/chat",
  phone: "5521993710218",
  body: '{"mode":"general","message":"qual o pix?"}',
};

describe("assinatura do app de serviço", () => {
  it("token: id do app + segredo", () => {
    const token = formatServiceToken("cmabc", "s3cr3t.with.dots");
    assert.deepEqual(parseServiceToken(token), { clientId: "cmabc", secret: "s3cr3t.with.dots" });
    assert.equal(parseServiceToken("pla_x.y"), null);
    assert.equal(parseServiceToken("pls_semponto"), null);
  });

  it("aceita a assinatura certa dentro do prazo", () => {
    const sig = signServiceRequest("segredo", parts);
    assert.match(sig, /^v1=[0-9a-f]{64}$/);
    assert.equal(verifyServiceSignature("segredo", parts, sig, NOW + 1000), "ok");
  });

  it("recusa telefone, corpo ou caminho trocados", () => {
    const sig = signServiceRequest("segredo", parts);
    assert.equal(verifyServiceSignature("segredo", { ...parts, phone: "5521900000000" }, sig, NOW), "bad");
    assert.equal(verifyServiceSignature("segredo", { ...parts, body: parts.body + " " }, sig, NOW), "bad");
    assert.equal(verifyServiceSignature("segredo", { ...parts, path: "/api/v1/users" }, sig, NOW), "bad");
    assert.equal(verifyServiceSignature("outro", parts, sig, NOW), "bad");
  });

  it("recusa assinatura velha", () => {
    const sig = signServiceRequest("segredo", parts);
    assert.equal(verifyServiceSignature("segredo", parts, sig, NOW + SIGNATURE_MAX_AGE_MS + 1), "expired");
  });
});
