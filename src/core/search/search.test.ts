import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SearchHit } from "./search-entry";
import { detectSearchPatterns, patternLabel } from "./search-patterns";
import { groupHits } from "./search-ranking";
import { foldText, phoneKeywords, plateKeywords, queryTokens, snippetOf } from "./search-text";

const today = { year: 2026 };
const kinds = (q: string) => detectSearchPatterns(q, today).map((p) => p.kind);

describe("detectSearchPatterns", () => {
  it("placa antiga e Mercosul, com ou sem traço", () => {
    assert.deepEqual(detectSearchPatterns("tuj-4i72", today), [{ kind: "plate", value: "TUJ4I72" }]);
    assert.deepEqual(kinds("ABC1234"), ["plate"]);
    assert.deepEqual(kinds("abc 1d23"), ["plate"]);
  });

  it("código da locação", () => {
    assert.deepEqual(detectSearchPatterns("loc-debawqzo", today), [{ kind: "rentalCode", value: "LOC-DEBAWQZO" }]);
    assert.deepEqual(detectSearchPatterns("LOCDEBAWQZO", today), [{ kind: "rentalCode", value: "LOC-DEBAWQZO" }]);
  });

  it("CPF só com dígito verificador válido", () => {
    assert.deepEqual(kinds("529.982.247-25"), ["cpf"]);
    assert.deepEqual(kinds("52998224725"), ["cpf", "phone"]); // 11 dígitos soltos: pode ser os dois
    assert.deepEqual(kinds("529.982.247-26"), []);
  });

  it("telefone com DDD, com e sem máscara e com 55", () => {
    assert.deepEqual(detectSearchPatterns("(21) 99371-0218", today), [{ kind: "phone", value: "21993710218" }]);
    assert.deepEqual(detectSearchPatterns("+55 21 99371-0218", today), [{ kind: "phone", value: "21993710218" }]);
    assert.deepEqual(kinds("2133710218"), ["phone"]);
    assert.deepEqual(kinds("993710218"), []);
  });

  it("valor só com sinal de dinheiro (vírgula ou R$)", () => {
    assert.deepEqual(detectSearchPatterns("130,16", today), [{ kind: "amount", value: 130.16 }]);
    assert.deepEqual(detectSearchPatterns("R$ 1.234,5", today), [{ kind: "amount", value: 1234.5 }]);
    assert.deepEqual(detectSearchPatterns("R$450", today), [{ kind: "amount", value: 450 }]);
    assert.deepEqual(kinds("2026"), []);
    assert.deepEqual(kinds("450"), []);
  });

  it("data com e sem ano; dia que não existe não vira data", () => {
    assert.deepEqual(detectSearchPatterns("22/07", today), [
      { kind: "date", dates: ["2026-07-22", "2025-07-22", "2027-07-22"], label: "22/07" },
    ]);
    assert.deepEqual(detectSearchPatterns("1/2/26", today), [
      { kind: "date", dates: ["2026-02-01"], label: "01/02/2026" },
    ]);
    assert.deepEqual(kinds("31/02/2026"), []);
    // 2025–2027 não têm 29/02.
    assert.deepEqual(kinds("29/02"), []);
    assert.deepEqual(detectSearchPatterns("29/02/2028", today)[0], { kind: "date", dates: ["2028-02-29"], label: "29/02/2028" });
  });

  it("e-mail e E2E do pix", () => {
    assert.deepEqual(detectSearchPatterns("Fulano@Mail.com", today), [{ kind: "email", value: "fulano@mail.com" }]);
    assert.deepEqual(kinds("E18236120202611121530s0123456789"), ["e2e"]);
  });

  it("texto comum não vira padrão", () => {
    assert.deepEqual(kinds("joão silva"), []);
    assert.deepEqual(kinds("honda cg 160"), []);
  });

  it("rótulo do atalho", () => {
    assert.equal(patternLabel({ kind: "plate", value: "TUJ4I72" }), "Placa TUJ-4I72");
    assert.equal(patternLabel({ kind: "amount", value: 130.16 }), "Valor R$ 130,16");
  });
});

describe("search-text", () => {
  it("dobra acento e caixa", () => {
    assert.equal(foldText("Manutenção  Preventiva!"), "manutencao preventiva");
  });
  it("palavras da busca", () => {
    assert.deepEqual(queryTokens("João da Silva"), ["joao", "da", "silva"]);
    assert.deepEqual(queryTokens("a b"), []);
    assert.deepEqual(queryTokens("cg 160"), ["cg", "160"]);
  });
  it("trecho em volta da palavra", () => {
    const body = `${"x ".repeat(60)}troca de óleo 20w50 ${"y ".repeat(60)}`;
    const snip = snippetOf(body, ["oleo"]);
    assert.ok(snip?.includes("troca de óleo 20w50"));
    assert.ok(snip?.startsWith("…") && snip.endsWith("…"));
    assert.equal(snippetOf("nada aqui", ["oleo"]), null);
  });
  it("chaves de telefone e placa", () => {
    assert.deepEqual(phoneKeywords("+55 (21) 99371-0218"), ["5521993710218", "21993710218"]);
    assert.deepEqual(plateKeywords("TUJ4I72"), ["tuj4i72", "tuj-4i72"]);
  });
});

const hit = (over: Partial<SearchHit>): SearchHit => ({
  entityType: "customer",
  entityId: "c1",
  title: "Fulano",
  subtitle: null,
  body: null,
  targetType: "customer",
  targetId: "c1",
  boost: 0,
  occurredAt: null,
  details: [],
  score: 1,
  match: "text",
  ...over,
});

describe("groupHits", () => {
  const now = new Date("2026-11-12T12:00:00Z");

  it("ordem fixa: locações, cobranças, clientes, veículos…", () => {
    const groups = groupHits(
      [
        hit({ entityType: "vehicle", entityId: "v1", score: 3 }),
        hit({ entityType: "customer", entityId: "c1", score: 2 }),
        hit({ entityType: "rental", entityId: "r1", score: 0.5 }),
        hit({ entityType: "payment", entityId: "p1", score: 0.4 }),
      ],
      { tokens: [], perGroup: 5, shortcutLabel: null, now },
    );
    assert.deepEqual(groups.map((g) => g.key), ["rental", "payment", "customer", "vehicle"]);
  });

  it("achado por padrão vai para o Atalho uma vez só", () => {
    const groups = groupHits(
      [hit({ entityType: "vehicle", entityId: "v1", match: "pattern" }), hit({ entityType: "vehicle", entityId: "v1", score: 4 })],
      { tokens: [], perGroup: 5, shortcutLabel: "Placa TUJ-4I72", now },
    );
    assert.equal(groups.length, 1);
    assert.equal(groups[0].key, "shortcut");
    assert.equal(groups[0].label, "Placa TUJ-4I72");
  });

  it("corta por grupo e conta o total; ativo e recente sobem", () => {
    const many = Array.from({ length: 7 }, (_, i) => hit({ entityId: `c${i}`, score: 1 }));
    many.push(hit({ entityId: "alive", score: 1, boost: 3 }));
    many.push(hit({ entityId: "recent", score: 1, occurredAt: new Date("2026-11-10T00:00:00Z") }));
    const [group] = groupHits(many, { tokens: [], perGroup: 5, shortcutLabel: null, now });
    assert.equal(group.items.length, 5);
    assert.equal(group.total, 9);
    assert.deepEqual(group.items.slice(0, 2).map((i) => i.id), ["alive", "recent"]);
  });
});
