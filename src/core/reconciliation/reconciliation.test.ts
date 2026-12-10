import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  dismissKey,
  LINE_TARGET,
  nameScore,
  paymentDay,
  suggestReconciliations,
  type ReconInput,
} from "./reconciliation";

const base = (): ReconInput => ({
  credits: [],
  customers: [
    { id: "ruan", name: "Ruan Soares Guimarães" },
    { id: "will", name: "Willamys Tavares Lourenço" },
    { id: "dan", name: "Daniel Ribeiro das Flores" },
  ],
  rentals: [
    { id: "r-ruan", code: "LOC-RUAN", customerId: "ruan", ratePeriod: "DAILY", live: true, plate: "AAA1A11" },
    { id: "r-will", code: "LOC-WILL", customerId: "will", ratePeriod: "WEEKLY", live: true, plate: "TUE9H03" },
    { id: "r-dan", code: "LOC-DAN", customerId: "dan", ratePeriod: "MONTHLY", live: true, plate: null },
  ],
  openCharges: [
    { id: "p-will-1", customerId: "will", rentalId: "r-will", rentalCode: "LOC-WILL", amount: 400, dueDate: "2026-11-09", label: "Aluguel", channel: "manual" as const },
    { id: "p-will-2", customerId: "will", rentalId: "r-will", rentalCode: "LOC-WILL", amount: 400, dueDate: "2026-11-02", label: "Aluguel", channel: "manual" as const },
    { id: "p-dan", customerId: "dan", rentalId: "r-dan", rentalCode: "LOC-DAN", amount: 960, dueDate: "2026-11-01", label: "Aluguel", channel: "manual" as const },
    { id: "p-ruan", customerId: "ruan", rentalId: "r-ruan", rentalCode: "LOC-RUAN", amount: 85, dueDate: "2026-11-10", label: "Aluguel", channel: "manual" as const },
  ],
  recorded: [],
  linked: new Set(),
  dismissed: new Set(),
});

const credit = (key: string, payerName: string, amount: number, date = "2026-11-10", legacyKey: string | null = null) => ({
  key,
  legacyKey,
  payerName,
  amount,
  date,
});

describe("nameScore", () => {
  it("nome do banco sem acento casa com o cadastro", () => {
    assert.ok(nameScore("Ruan Soares Guimaraes", "Ruan Soares Guimarães") >= 0.95);
    assert.ok(nameScore("Willamys Tavares Lourenco", "Willamys Tavares Lourenço") >= 0.95);
  });
  it("outra pessoa não casa", () => {
    assert.ok(nameScore("Roberto Raymundo Ferreira Junior", "Ruan Soares Guimarães") < 0.85);
  });
});

describe("suggestReconciliations", () => {
  it("diária: sugere registrar o pix recebido na locação", () => {
    const input = { ...base(), credits: [credit("k1", "Ruan Soares Guimaraes", 100)] };
    const [s] = suggestReconciliations(input);
    assert.equal(s.customer.id, "ruan");
    assert.equal(s.targets[0].kind, "receipt");
    assert.equal(s.confidence, "high");
    // A cobrança da diária não vira alternativa: o pix recebido já a quita.
    assert.equal(s.targets.length, 1);
  });

  it("semanal: valor igual → dar baixa na cobrança mais antiga primeiro", () => {
    const input = { ...base(), credits: [credit("k2", "Willamys Tavares Lourenco", 400)] };
    const [s] = suggestReconciliations(input);
    assert.deepEqual(s.targets.map((t) => t.key), ["settle:p-will-2", "settle:p-will-1"]);
    assert.equal(s.confidence, "high");
  });

  it("valor diferente: sugere a mais antiga em aberto, com confiança média", () => {
    const input = { ...base(), credits: [credit("k3", "Daniel Ribeiro das Flores", 500)] };
    const [s] = suggestReconciliations(input);
    assert.equal(s.targets[0].key, "settle:p-dan");
    assert.equal(s.targets[0].kind === "settle" && s.targets[0].exact, false);
    assert.equal(s.confidence, "medium");
  });

  it("quem não é cliente, débito e valor zero ficam de fora", () => {
    const input = {
      ...base(),
      credits: [credit("k4", "Roberto Raymundo Ferreira Junior", 200), credit("k5", "Ruan Soares Guimaraes", 0)],
    };
    assert.equal(suggestReconciliations(input).length, 0);
  });

  it("linha ligada a um registro (bankKey) some — pela chave nova ou pela antiga", () => {
    const input = {
      ...base(),
      credits: [credit("inter:1", "Ruan Soares Guimaraes", 100), credit("inter:2", "Ruan Soares Guimaraes", 100, "2026-11-10", "L2")],
      linked: new Set(["inter:1", "L2"]),
    };
    assert.equal(suggestReconciliations(input).length, 0);
  });

  it("dois pix iguais no dia, um já conciliado pela ligação: o outro continua sugerido", () => {
    const input = {
      ...base(),
      credits: [credit("inter:a", "Ruan Soares Guimaraes", 100), credit("inter:b", "Ruan Soares Guimaraes", 100)],
      linked: new Set(["inter:a"]),
      // The linked receipt is NOT in `recorded` (only unlinked records feed the fallback).
      recorded: [],
    };
    const out = suggestReconciliations(input);
    assert.deepEqual(out.map((s) => s.credit.key), ["inter:b"]);
  });

  it("dispensa gravada pela chave antiga continua valendo", () => {
    const dismissed = new Set([dismissKey("L1", LINE_TARGET)]);
    const input = { ...base(), credits: [credit("inter:1", "Ruan Soares Guimaraes", 100, "2026-11-10", "L1")], dismissed };
    assert.equal(suggestReconciliations(input).length, 0);
  });

  it("recuo legado (registro sem ligação): já registrado no dia e valor some sozinho — um por pix", () => {
    const input = {
      ...base(),
      credits: [credit("a", "Ruan Soares Guimaraes", 100), credit("b", "Ruan Soares Guimaraes", 100)],
      recorded: [{ customerId: "ruan", date: "2026-11-10", amount: 100 }],
    };
    const out = suggestReconciliations(input);
    assert.equal(out.length, 1);
    assert.equal(out[0].credit.key, "b");
  });

  it("'não é este' tira o par e passa à próxima opção; 'ignorar' tira a linha", () => {
    const dismissed = new Set([dismissKey("k2", "settle:p-will-2")]);
    const [s] = suggestReconciliations({ ...base(), credits: [credit("k2", "Willamys Tavares Lourenco", 400)], dismissed });
    assert.deepEqual(s.targets.map((t) => t.key), ["settle:p-will-1"]);

    const all = new Set([dismissKey("k2", "settle:p-will-2"), dismissKey("k2", "settle:p-will-1")]);
    assert.equal(suggestReconciliations({ ...base(), credits: [credit("k2", "Willamys Tavares Lourenco", 400)], dismissed: all }).length, 0);

    const line = new Set([dismissKey("k1", LINE_TARGET)]);
    assert.equal(suggestReconciliations({ ...base(), credits: [credit("k1", "Ruan Soares Guimaraes", 100)], dismissed: line }).length, 0);
  });

  it("mais recente primeiro", () => {
    const input = {
      ...base(),
      credits: [credit("old", "Ruan Soares Guimaraes", 100, "2026-11-07"), credit("new", "Ruan Soares Guimaraes", 76, "2026-11-11")],
    };
    assert.deepEqual(suggestReconciliations(input).map((s) => s.credit.key), ["new", "old"]);
  });
});

describe("paymentDay", () => {
  it("data de calendário (meia-noite UTC) é o próprio dia", () => {
    assert.equal(paymentDay(new Date("2026-11-10T00:00:00.000Z")), "2026-11-10");
  });
  it("instante é lido em Brasília (22h do dia 10 não vira dia 11)", () => {
    assert.equal(paymentDay(new Date("2026-11-11T01:00:00.000Z")), "2026-11-10");
    assert.equal(paymentDay(new Date("2026-11-10T15:00:00.000Z")), "2026-11-10");
  });
});
