import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { contractHtmlToText } from "./contract-text";

describe("contractHtmlToText", () => {
  it("keeps paragraphs, headings and list items readable", () => {
    const text = contractHtmlToText(
      "<article><h1>CONTRATO</h1><p>O <strong>LOCATÁRIO</strong> paga R$&nbsp;450,00.</p><ul><li>Moto</li><li>Capacete</li></ul></article>",
    );
    assert.equal(text, "CONTRATO\nO LOCATÁRIO paga R$ 450,00.\n- Moto\n- Capacete");
  });
});
