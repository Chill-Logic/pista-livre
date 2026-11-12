import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { closest, similarity, soundOf } from "./fuzzy";

const customers = [
  "Willamys Tavares Lourenço",
  "William Souza",
  "Roberto Raymundo Ferreira Júnior",
  "Juliana Ferreira Campos",
  "Paulo Demo Ribeiro",
];

describe("fuzzy", () => {
  it("som parecido", () => {
    assert.equal(soundOf("Willamys"), "uilamis");
    assert.equal(soundOf("Thiago"), "tiago");
  });

  it("Will, wiliam, ilamis e willames acham o Willamys", () => {
    for (const said of ["Will", "wiliam", "ilamis", "willames", "Uilamis"]) {
      const found = closest(said, customers, (c) => c);
      assert.equal(found[0] === "Willamys Tavares Lourenço" || found.includes("Willamys Tavares Lourenço"), true, said);
    }
  });

  it("raimundo acha o Raymundo; nome bem diferente não acha nada", () => {
    assert.deepEqual(closest("raimundo", customers, (c) => c), ["Roberto Raymundo Ferreira Júnior"]);
    assert.deepEqual(closest("Marcelo", customers, (c) => c), []);
  });

  it("placa com um caractere trocado", () => {
    assert.ok(similarity("RJL6G98", "RJL6G99 Yamaha Factor 150") >= 0.6);
  });
});
