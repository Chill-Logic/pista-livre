import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { continuationModel, continuationPrompt, parseContinuation } from "./whatsapp-continuation";

describe("WhatsApp: a conversa continua com o bot?", () => {
  it("só um JSON com comigo=true vale como sim; o resto é silêncio", () => {
    assert.equal(parseContinuation('{"comigo": true}'), true);
    assert.equal(parseContinuation('```json\n{"comigo": true}\n```'), true);
    assert.equal(parseContinuation('{"comigo": false}'), false);
    assert.equal(parseContinuation('{"comigo": "sim"}'), false);
    assert.equal(parseContinuation("acho que sim"), false);
    assert.equal(parseContinuation(""), false);
  });

  it("leva só as últimas 8 linhas, com o bot como Livrinho, e diz quem escreveu", () => {
    const history = Array.from({ length: 12 }, (_, i) => ({ role: "user" as const, text: `[10:0${i % 10}] Fulano: linha ${i}` }));
    history.push({ role: "assistant" as const, text: "O Ruan deve R$ 85,00." } as never);
    const prompt = continuationPrompt({ history, speaker: "Jhonathan", message: "e o contrato dele?" });
    assert.doesNotMatch(prompt, /linha 4\b/);
    assert.match(prompt, /linha 11/);
    assert.match(prompt, /Livrinho: O Ruan deve R\$ 85,00\./);
    assert.match(prompt, /Mensagem nova de Jhonathan: e o contrato dele\?/);
  });

  it("na Anthropic usa o modelo pequeno; nos outros, o configurado", () => {
    assert.equal(continuationModel({ provider: "anthropic", model: "claude-opus-5-5", apiKey: "k" }).model, "claude-haiku-5-5");
    assert.equal(continuationModel({ provider: "openai", model: "gpt-x", apiKey: "k" }).model, "gpt-x");
  });
});
