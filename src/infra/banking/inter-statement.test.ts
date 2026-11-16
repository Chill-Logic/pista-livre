import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { counterpartyFrom, partiesFrom, toBankTransaction } from "./inter-statement";

const US = { nomePagador: "PISTA LIVRE LOCACOES LTDA", cpfCnpjPagador: "66792258000186" };

describe("counterpartyFrom", () => {
  it("num débito a contraparte é quem RECEBEU, não nós", () => {
    const party = counterpartyFrom(
      { ...US, nomeRecebedor: "Bom Preco Moto Pecas", cpfCnpjRecebedor: "12345678000199" },
      "D",
    );
    assert.equal(party?.name, "Bom Preco Moto Pecas");
    assert.equal(party?.document, "12345678000199");
  });

  it("num crédito a contraparte é quem PAGOU", () => {
    const party = counterpartyFrom(
      {
        nomePagador: "Ruan Soares Guimaraes",
        cpfCnpjPagador: "20084732792",
        nomeRecebedor: "PISTA LIVRE LOCACOES LTDA",
        cpfCnpjRecebedor: "66792258000186",
      },
      "C",
    );
    assert.equal(party?.name, "Ruan Soares Guimaraes");
  });

  it("débito com só o nosso lado informado não vira contraparte", () => {
    const party = counterpartyFrom({ ...US, endToEndId: "E123" }, "D");
    assert.equal(party?.name, null);
    assert.equal(party?.document, null);
    assert.equal(party?.endToEndId, "E123");
  });

  it("boleto: acha o beneficiário por padrão de nome, pulando o pagador", () => {
    const party = counterpartyFrom(
      { ...US, nomeEmpresaBeneficiaria: "BANCO YAMAHA MOTOR DO BRASIL SA" },
      "D",
    );
    assert.equal(party?.name, "BANCO YAMAHA MOTOR DO BRASIL SA");
  });

  it("toBankTransaction passa a operação adiante", () => {
    const t = toBankTransaction({
      tipoOperacao: "D",
      valor: "65",
      titulo: "Pix enviado",
      detalhes: { ...US, nomeRecebedor: "Bom Preco Moto Pecas" },
    });
    assert.equal(t.counterparty?.name, "Bom Preco Moto Pecas");
  });
});

describe("partiesFrom", () => {
  it("lê o documento de cada lado só pelas chaves dele", () => {
    assert.deepEqual(
      partiesFrom({
        nomePagador: "Pista Livre Locacoes Ltda",
        cpfCnpjPagador: "66792258000186",
        cpfCnpjRecebedor: "66.792.258/0001-86",
      }),
      { payerDocument: "66792258000186", payeeDocument: "66.792.258/0001-86" },
    );
    assert.deepEqual(partiesFrom({ cpfCnpjPagador: "66792258000186" }), {
      payerDocument: "66792258000186",
      payeeDocument: null,
    });
  });
});
