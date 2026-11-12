import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseHelpIntent } from "./help-intent";

describe("parseHelpIntent", () => {
  it("lê o JSON do classificador (com ou sem cerca de código)", () => {
    assert.deepEqual(parseHelpIntent('{"onde": true, "ensinar": false}'), { where: true, teach: false, offTopic: false });
    assert.deepEqual(parseHelpIntent('```json\n{"onde": false, "ensinar": true}\n```'), { where: false, teach: true, offTopic: false });
  });
  it("fora do escopo", () => {
    assert.equal(parseHelpIntent('{"onde": false, "ensinar": false, "fora": true}').offTopic, true);
  });
  it("resposta estranha = sem ajuda na tela", () => {
    assert.deepEqual(parseHelpIntent("talvez"), { where: false, teach: false, offTopic: false });
    assert.deepEqual(parseHelpIntent('{"onde": "sim"}'), { where: false, teach: false, offTopic: false });
  });
});
