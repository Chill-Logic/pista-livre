import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { whoIsWhoContext } from "./team-names";

describe("quem é quem no WhatsApp", () => {
  const names = new Map([
    ["5521911110000", "Jessica Souza"],
    ["5521981664558", "Leonardo Lima"],
  ]);

  it("traduz o nome do WhatsApp (apelido, outro alfabeto) para o do cadastro", () => {
    const text = whoIsWhoContext(
      [
        { name: "ジェシカ", phone: "5521911110000" },
        { name: "Leonardo", phone: "5521981664558" },
      ],
      names,
    );
    assert.match(text, /"ジェシカ" no WhatsApp = Jessica Souza \(equipe\)/);
    assert.match(text, /"Leonardo" no WhatsApp = Leonardo Lima \(equipe\)/);
    assert.match(text, /Use sempre o nome do cadastro/);
  });

  it("quem não é da equipe, ou já usa o nome do cadastro, não entra", () => {
    assert.equal(whoIsWhoContext([{ name: "Itaú", phone: "551140044828" }], names), "");
    assert.equal(whoIsWhoContext([{ name: "Jessica Souza", phone: "5521911110000" }], names), "");
  });
});
