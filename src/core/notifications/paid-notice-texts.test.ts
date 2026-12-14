import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { partnerPayoutPaidText, reimbursementPaidText } from "./paid-notice-texts";

const day = (s: string) => new Date(`${s}T00:00:00Z`);

describe("aviso de reembolso pago", () => {
  it("diz valor, data, veículo e motivo, e anuncia o comprovante", () => {
    const t = reimbursementPaidText({ customerName: "Willamys Tavares Lourenço", amount: 43, paidAt: day("2026-12-14"), reason: "Troca de óleo", vehicle: "ABC1D23", receipts: 1 });
    assert.match(t, /^Olá, Willamys!/);
    assert.match(t, /reembolso do veículo ABC1D23 \(Troca de óleo\) de R\$\s43,00 foi pago em 14\/12\/2026/);
    assert.match(t, /Segue o comprovante\./);
  });
  it("sem comprovante não promete arquivo", () => {
    const t = reimbursementPaidText({ customerName: "Ana", amount: 10, paidAt: day("2026-12-01"), reason: null, vehicle: null, receipts: 0 });
    assert.doesNotMatch(t, /Segue/);
  });
});

describe("aviso de repasse pago", () => {
  it("lista os meses, o extrato e o comprovante", () => {
    const t = partnerPayoutPaidText({ partnerName: "Italo Silva", contractCode: "PAR-001", amount: 1234.5, paidAt: day("2026-12-10"), months: ["outubro de 2026", "novembro de 2026"], statements: 2, receipts: 1 });
    assert.match(t, /^Olá, Italo!/);
    assert.match(t, /repasse de outubro de 2026 e novembro de 2026 do contrato PAR-001 foi pago em 10\/12\/2026: R\$\s1\.234,50/);
    assert.match(t, /Seguem os extratos e o comprovante\./);
  });
  it("um extrato só fica no singular", () => {
    const t = partnerPayoutPaidText({ partnerName: "Italo", contractCode: "PAR-001", amount: 100, paidAt: day("2026-12-10"), months: ["novembro de 2026"], statements: 1, receipts: 0 });
    assert.match(t, /Segue o extrato\./);
  });
});
