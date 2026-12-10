import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { StatementService } from "./statement.service";
import type { BankReadPort, BankTransaction } from "../ports/bank-read.port";
import type { MarkAutoInternalData, StatementRepository } from "./statement.repository";
import { interTransactionKey, type StatementNote } from "./statement.entity";

const CNPJ = "66792258000186";
const company = { legalName: "PISTA LIVRE LOCACOES LTDA", document: "66.792.258/0001-86" };

const tx = (patch: Partial<BankTransaction>): BankTransaction => ({
  date: "2026-10-26",
  type: "PIX",
  operation: "C",
  amount: 0,
  title: "Pix recebido",
  description: null,
  ...patch,
});

/** What the fake repository received from the automatic "internal" mark. */
const autoMarks: MarkAutoInternalData[] = [];

function service(
  items: BankTransaction[],
  notes: Partial<StatementNote>[] = [],
  asaasItems: Record<string, unknown>[] = [],
  opts: {
    warnings?: string[];
    getCompany?: () => Promise<typeof company | null>;
    listEmittedPix?: () => Promise<never[]>;
    failStatement?: boolean;
  } = {},
) {
  const bank = {
    getBalance: async () => ({ available: 592.11, total: 592.11 }),
    getStatement: async () => {
      if (opts.failStatement) throw new Error("inter fora");
      return { items, warnings: opts.warnings };
    },
  } as unknown as BankReadPort;
  const repo = {
    notesByKeys: async (_source: string, keys: string[]) =>
      notes
        .map((n) => ({ legacyKey: null, ...n }))
        .filter(
          (n) => keys.includes(n.transactionKey as string) || keys.includes(n.legacyKey as string),
        ),
    markAutoInternal: async (data: MarkAutoInternalData) => {
      autoMarks.push(data);
    },
  } as unknown as StatementRepository;
  const asaas = {
    listTransactions: async () => ({ items: asaasItems, hasMore: false }),
  };
  return new StatementService(
    repo,
    asaas as never,
    bank,
    {} as never,
    {} as never,
    opts.listEmittedPix ?? (async () => []),
    opts.getCompany ?? (async () => company),
    (c) => c ?? "",
  );
}

// Dentro do dia o Inter devolve do mais novo ao mais antigo (como no extrato oficial).
const october = [
  // Entrada vinda da nossa outra conta: o Inter não repete o recebedor (somos nós).
  tx({ amount: 540, description: "Pista Livre Locacoes Ltda",
    parties: { payerDocument: CNPJ, payeeDocument: null } }),
  // Contraparte só por nome, sem documento: não dá para afirmar que é interna.
  tx({ amount: 40, description: "Pista Livre Locacoes Ltda",
    parties: { payerDocument: null, payeeDocument: null } }),
  tx({ amount: 410.93, operation: "D", title: "Pix enviado", description: "Mz2 Consultoria",
    parties: { payerDocument: CNPJ, payeeDocument: "11222333000144" } }),
  // Nosso lado informado com OUTRO documento: não é a nossa conta, não marca.
  tx({ amount: 77, description: "Pista Livre Locacoes Ltda",
    parties: { payerDocument: CNPJ, payeeDocument: "99888777000166" } }),
];

describe("StatementService.load (Inter)", () => {
  it("marca sozinha só quando a contraparte (com CNPJ) e a nossa conta são a empresa", async () => {
    const view = await service(october).load("INTER", { start: "2026-10-01", end: "2026-10-31" });
    const byAmount = new Map(view.lines.map((l) => [Math.abs(l.amount), l]));
    assert.equal(byAmount.get(540)?.internal, true);
    assert.equal(byAmount.get(40)?.internal, false);
    assert.equal(byAmount.get(40)?.internalSuggested, true);
    assert.equal(byAmount.get(410.93)?.internal, false);
    assert.equal(byAmount.get(77)?.internal, false);
    assert.equal(view.totals.internalIn, 540);
    assert.equal(view.totals.inflow, 117);
  });

  it("a decisão do operador (não é interna) vence a marcação automática", async () => {
    const svc = service(october, []);
    const first = await svc.load("INTER", { start: "2026-10-01", end: "2026-10-31" });
    const key = first.lines.find((l) => l.amount === 540)!.key;
    const view = await service(october, [{ transactionKey: key, note: "", internal: false }]).load(
      "INTER",
      { start: "2026-10-01", end: "2026-10-31" },
    );
    assert.equal(view.lines.find((l) => l.amount === 540)?.internal, false);
  });

  it("mantém a ordem do dia do Inter e monta o saldo corrido (26/10 do extrato oficial)", async () => {
    const day = october.slice(0, 1).concat(october[2]);
    const view = await service(day).load("INTER", { start: "2026-10-01", end: "2026-10-31" });
    assert.deepEqual(
      view.lines.map((l) => [l.amount, l.balance]),
      [
        [540, 592.11],
        [-410.93, 52.11],
      ],
    );
  });
});

describe("StatementService.load (Asaas)", () => {
  const asaasItems = [
    { id: "t540", date: "2026-10-26", type: "TRANSFER", value: -540, balance: 10,
      description: "Transação via Pix com chave para PISTA LIVRE LOCACOES LTDA" },
    { id: "t40", date: "2026-10-23", type: "TRANSFER", value: -40, balance: 550,
      description: "Transação via Pix com chave para PISTA LIVRE LOCACOES LTDA" },
    // Mesmo valor e dia de uma entrada nossa, mas para outra pessoa: não casa.
    { id: "t77", date: "2026-10-26", type: "TRANSFER", value: -77, balance: 590,
      description: "Transação via Pix com chave para FULANO DE TAL" },
  ];
  const inter = [
    tx({ date: "2026-10-26", amount: 540, parties: { payerDocument: CNPJ, payeeDocument: null } }),
    tx({ date: "2026-10-26", amount: 77, parties: { payerDocument: CNPJ, payeeDocument: null } }),
    // Entrada sem documento: não confirma o saque de 40.
    tx({ date: "2026-10-23", amount: 40, parties: { payerDocument: null, payeeDocument: null } }),
  ];
  const period = { start: "2026-10-01", end: "2026-10-31" };

  it("marca o saque que o Inter confirma ter recebido do nosso CNPJ", async () => {
    const view = await service(inter, [], asaasItems).load("ASAAS", period);
    const byKey = new Map(view.lines.map((l) => [l.key, l.internal]));
    assert.equal(byKey.get("t540"), true);
    assert.equal(byKey.get("t40"), false);
    assert.equal(byKey.get("t77"), false);
    assert.equal(view.totals.internalOut, 540);
  });

  it("entrada do Inter desmarcada pelo operador não confirma o saque", async () => {
    const first = await service(inter).load("INTER", period);
    const key = first.lines.find((l) => l.amount === 540)!.key;
    const view = await service(inter, [{ transactionKey: key, note: "", internal: false }], asaasItems)
      .load("ASAAS", period);
    assert.equal(view.lines.find((l) => l.key === "t540")?.internal, false);
  });

  it("entrada do Inter marcada à mão confirma o saque", async () => {
    const first = await service(inter).load("INTER", period);
    const key = first.lines.find((l) => l.amount === 40)!.key;
    const view = await service(inter, [{ transactionKey: key, note: "", internal: true }], asaasItems)
      .load("ASAAS", period);
    assert.equal(view.lines.find((l) => l.key === "t40")?.internal, true);
  });
});

describe("StatementService.load (Inter) — empresa só de um lado", () => {
  const period = { start: "2026-11-01", end: "2026-11-30" };
  it("boleto pago a terceiro não mostra o nosso CNPJ nem acende 'talvez interna'", async () => {
    const view = await service([
      // Sem recebedor no detalhes: o nome vem da descrição, o CNPJ é o nosso (pagador).
      tx({ date: "2026-11-16", operation: "D", type: "PAGAMENTO", title: "Pagamento de Título",
        description: "HINOVA PAY INSTITUICAO DE PAGA", amount: 205.42,
        counterparty: { name: null, document: CNPJ, endToEndId: null },
        parties: { payerDocument: CNPJ, payeeDocument: null } }),
      // Nome do outro, documento nosso (vazou do lado pagador).
      tx({ date: "2026-11-16", operation: "D", type: "PAGAMENTO", title: "Pagamento de Título",
        description: "BANCO PAN SA - AUTO PAN", amount: 609.67,
        counterparty: { name: "BANCO PAN SA - AUTO PAN", document: CNPJ, endToEndId: null },
        parties: { payerDocument: CNPJ, payeeDocument: null } }),
    ]).load("INTER", period);
    for (const line of view.lines) {
      assert.equal(line.counterparty?.includes(CNPJ), false, line.counterparty ?? "");
      assert.equal(line.internalSuggested, false, line.counterparty ?? "");
      assert.equal(line.internal, false);
    }
  });

  it("pix vindo da nossa outra conta continua sugerido e marcado", async () => {
    const view = await service([
      tx({ date: "2026-11-16", amount: 300, description: "Pista Livre Locacoes Ltda",
        counterparty: { name: "Pista Livre Locacoes Ltda", document: CNPJ, endToEndId: null },
        parties: { payerDocument: CNPJ, payeeDocument: null } }),
    ]).load("INTER", period);
    assert.equal(view.lines[0].internalSuggested, true);
    assert.equal(view.lines[0].internal, true);
    assert.ok(view.lines[0].counterparty?.includes(CNPJ));
  });
});

describe("StatementService.load (Inter) — chave estável e chave antiga", () => {
  const period = { start: "2026-12-01", end: "2026-12-31" };
  const pix = tx({ date: "2026-12-05", amount: 150, description: "Fulano de Tal",
    transactionId: "abc-123",
    counterparty: { name: "Fulano de Tal", document: "***.456.789-**", endToEndId: "E0001" } });
  const legacy = interTransactionKey(pix, 0);

  it("usa o idTransacao como chave e guarda a composta antiga", async () => {
    const view = await service([pix]).load("INTER", period);
    assert.equal(view.lines[0].key, "inter:abc-123");
    assert.equal(view.lines[0].legacyKey, legacy);
    assert.equal(view.lines[0].counterpartyName, "Fulano de Tal");
    assert.equal(view.lines[0].endToEndId, "E0001");
  });

  it("acha a nota gravada pela chave antiga (antes de dez/2026)", async () => {
    const view = await service([pix], [
      { id: "n1", transactionKey: legacy, note: "Aluguel do Fulano", internal: null },
    ]).load("INTER", period);
    assert.equal(view.lines[0].note, "Aluguel do Fulano");
  });

  it("a nota já na chave nova vence a antiga", async () => {
    const view = await service([pix], [
      { id: "n1", transactionKey: legacy, note: "antiga", internal: null },
      { id: "n2", transactionKey: "inter:abc-123", legacyKey: legacy, note: "nova", internal: null },
    ]).load("INTER", period);
    assert.equal(view.lines[0].note, "nova");
  });

  it("sem o extrato completo (sem id), acha pela antiga a nota já passada para a nova", async () => {
    const simple = { ...pix, transactionId: null, counterparty: null };
    const view = await service([simple], [
      { id: "n2", transactionKey: "inter:abc-123", legacyKey: legacy, note: "nova", internal: null },
    ]).load("INTER", period);
    assert.equal(view.lines[0].key, legacy);
    assert.equal(view.lines[0].legacyKey, null);
    assert.equal(view.lines[0].note, "nova");
  });
});

describe("StatementService.load — falhas em volta viram aviso", () => {
  const period = { start: "2026-10-01", end: "2026-10-31" };

  it("repassa o aviso do banco (extrato completo caiu)", async () => {
    const view = await service(october, [], [], { warnings: ["extrato simples"] }).load("INTER", period);
    assert.equal(view.error, null);
    assert.deepEqual(view.warnings, ["extrato simples"]);
  });

  it("dados da empresa fora do ar: avisa que as internas não foram reconhecidas", async () => {
    const view = await service(october, [], [], {
      getCompany: async () => {
        throw new Error("db");
      },
    }).load("INTER", period);
    assert.equal(view.warnings.length, 1);
    assert.match(view.warnings[0], /transferências entre as nossas contas/);
    assert.equal(view.totals.internalCount, 0);
  });

  it("pix emitidos fora do ar: avisa, e o extrato continua", async () => {
    const view = await service(october, [], [], {
      listEmittedPix: async () => {
        throw new Error("db");
      },
    }).load("INTER", period);
    assert.equal(view.lines.length, 4);
    assert.match(view.warnings.join(" "), /pix que o sistema emitiu/);
  });

  it("Inter fora do ar na conferência do Asaas: avisa que os saques contam como saída", async () => {
    const asaasItems = [
      { id: "t540", date: "2026-10-26", type: "TRANSFER", value: -540, balance: 10,
        description: "Transação via Pix com chave para PISTA LIVRE LOCACOES LTDA" },
    ];
    const view = await service([], [], asaasItems, { failStatement: true }).load("ASAAS", period);
    assert.equal(view.error, null);
    assert.equal(view.lines[0].internal, false);
    assert.match(view.warnings.join(" "), /conferir no Inter/);
  });
});

describe("StatementService.load — marca interna automática é gravada", () => {
  const period = { start: "2026-10-01", end: "2026-10-31" };

  it("grava a marca na primeira leitura de quem ninguém classificou", async () => {
    autoMarks.length = 0;
    const view = await service(october).load("INTER", period);
    const line = view.lines.find((l) => l.amount === 540)!;
    assert.equal(line.internal, true);
    assert.equal(autoMarks.length, 1);
    assert.deepEqual(autoMarks[0].noteIds, []);
    assert.deepEqual(autoMarks[0].create.map((c) => c.transactionKey), [line.key]);
  });

  it("nota sem classificação recebe a marca; a decisão da pessoa não é tocada", async () => {
    const first = await service(october).load("INTER", period);
    const key = first.lines.find((l) => l.amount === 540)!.key;
    autoMarks.length = 0;
    await service(october, [{ id: "n1", transactionKey: key, note: "texto", internal: null }]).load("INTER", period);
    assert.deepEqual(autoMarks[0].noteIds, ["n1"]);
    assert.deepEqual(autoMarks[0].create, []);
    autoMarks.length = 0;
    await service(october, [{ id: "n1", transactionKey: key, note: "", internal: false }]).load("INTER", period);
    assert.equal(autoMarks.length, 0);
  });
});
