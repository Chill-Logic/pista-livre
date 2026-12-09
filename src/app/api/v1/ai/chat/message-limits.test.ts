import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_MESSAGE_CHARS, OLD_MESSAGE_CHARS, clipHistory, clipMessage } from "./message-limits";

test("um contrato inteiro colado como texto chega inteiro", () => {
  const contract = "cláusula ".repeat(6_000); // ~54 mil caracteres
  assert.equal(clipMessage(contract), contract);
});

test("o que passa do teto é cortado com aviso, nunca em silêncio", () => {
  const text = "a".repeat(MAX_MESSAGE_CHARS + 10);
  const clipped = clipMessage(text);
  assert.ok(clipped.startsWith("a".repeat(MAX_MESSAGE_CHARS)));
  assert.match(clipped, /mensagem cortada: 10 caracteres não couberam/);
});

test("histórico: as mais novas ficam inteiras; as antigas, além do orçamento, só o começo", () => {
  const big = "x".repeat(90_000);
  const history = [
    { role: "user", text: big }, // antiga: passa do orçamento
    { role: "assistant", text: "ok" },
    { role: "user", text: big },
    { role: "user", text: big },
  ];
  const out = clipHistory(history);
  assert.equal(out.length, 4);
  assert.equal(out[3].text, big);
  assert.equal(out[2].text, big);
  assert.equal(out[1].text, "ok");
  assert.ok(out[0].text.startsWith("x".repeat(OLD_MESSAGE_CHARS)));
  assert.match(out[0].text, /resumida no histórico/);
  assert.equal(out[0].role, "user");
});
