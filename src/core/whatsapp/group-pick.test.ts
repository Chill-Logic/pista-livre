import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { pickGroups } from "./group-pick";

const groups = [
  { id: "1@g.us", subject: "Movimentações <> Pista Livre🚘" },
  { id: "2@g.us", subject: "Livreto" },
];

describe("qual grupo ler", () => {
  it("sem nome, todos os grupos da pessoa", () => {
    assert.deepEqual(pickGroups(groups).map((g) => g.id), ["1@g.us", "2@g.us"]);
  });

  it("pelo id ou por um pedaço do nome, sem acento nem emoji", () => {
    assert.deepEqual(pickGroups(groups, "2@g.us").map((g) => g.id), ["2@g.us"]);
    assert.deepEqual(pickGroups(groups, "movimentacoes").map((g) => g.id), ["1@g.us"]);
    assert.deepEqual(pickGroups(groups, "pista livre").map((g) => g.id), ["1@g.us"]);
    assert.deepEqual(pickGroups(groups, "LIVRETO").map((g) => g.id), ["2@g.us"]);
  });

  it("nome que não bate com nenhum = nenhum", () => {
    assert.deepEqual(pickGroups(groups, "sócios"), []);
  });
});
