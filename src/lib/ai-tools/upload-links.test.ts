import assert from "node:assert/strict";
import { test } from "node:test";
import { UPLOAD_LINK_TTL_MS, createUploadToken, readUploadToken } from "./upload-links";

const SECRET = "s3cr3t";

test("a fresh token says who sent it", () => {
  const { token, expiresAt } = createUploadToken(SECRET, "user-1", 1_000);
  assert.equal(expiresAt.getTime(), 1_000 + UPLOAD_LINK_TTL_MS);
  assert.deepEqual(readUploadToken(SECRET, token, 2_000), { userId: "user-1" });
});

test("an expired token is refused", () => {
  const { token } = createUploadToken(SECRET, "user-1", 1_000);
  assert.equal(readUploadToken(SECRET, token, 1_000 + UPLOAD_LINK_TTL_MS), null);
});

test("another secret, a changed payload or a changed signature are refused", () => {
  const { token } = createUploadToken(SECRET, "user-1", 1_000);
  assert.equal(readUploadToken("outro", token, 2_000), null);
  const [body, mac] = token.split(".");
  const forged = Buffer.from(JSON.stringify({ u: "admin", e: 9e15, n: "x" })).toString("base64url");
  assert.equal(readUploadToken(SECRET, `${forged}.${mac}`, 2_000), null);
  assert.equal(readUploadToken(SECRET, `${body}.${mac.slice(0, -2)}AA`, 2_000), null);
  assert.equal(readUploadToken(SECRET, `${body}.${mac}.extra`, 2_000), null);
  assert.equal(readUploadToken(SECRET, "lixo", 2_000), null);
});

test("two tokens for the same person are different", () => {
  assert.notEqual(createUploadToken(SECRET, "u", 1).token, createUploadToken(SECRET, "u", 1).token);
});
