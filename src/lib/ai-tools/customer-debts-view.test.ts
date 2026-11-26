import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CustomerDebtsOverview } from "@/core/customer-debts/customer-debt.service";
import { customerDebtsView } from "./customer-debts-view";

const d = (iso: string) => new Date(`${iso}T00:00:00Z`);

/** The Ruan case, as the screen showed it on 21/11/2026. */
const ruan: CustomerDebtsOverview = {
  standings: [
    {
      debt: {
        id: "d1", customerId: "c1", origin: "CLAIM", description: "Franquia Seguro", amount: 1870.44,
        incurredAt: d("2026-07-31"), startsAt: d("2026-10-06"), notes: null, maintenanceId: null, expenseId: null, createdByUserId: null, createdAt: d("2026-10-06"),
      },
      paidFromRent: 497.14, paidDirect: 0, balance: 1373.3, settledAt: null, payments: [],
    },
    {
      debt: {
        id: "d2", customerId: "c1", origin: "SETTLEMENT", description: "Diferença do pix da pastilha de freio", amount: 10,
        incurredAt: d("2026-07-22"), startsAt: d("2026-11-12"), notes: "troco não devolvido", maintenanceId: null, expenseId: null, createdByUserId: null, createdAt: d("2026-11-12"),
      },
      paidFromRent: 0, paidDirect: 0, balance: 10, settledAt: null, payments: [],
    },
  ],
  totalBalance: 1383.3,
  weeklyShare: 0,
  applied: [],
  rentBalances: [{ rentalId: "r1", code: "LOC-4QENT6SO", endDate: d("2026-11-19"), balance: 1530 }],
  totalOwed: 2913.3,
  transferredFrom: {},
};

describe("débitos do cliente para a IA: os números da tela", () => {
  it("total, aluguel das encerradas e cada débito com o que já foi pago e o que falta", () => {
    const v = customerDebtsView(ruan);
    assert.equal(v.saldo_devedor_total, 2913.3);
    assert.deepEqual(v.aluguel_em_aberto_de_locacoes_encerradas.map((r) => [r.locacao, r.encerrada_em, r.valor]), [
      ["LOC-4QENT6SO", "2026-11-19", 1530],
    ]);
    const [sinistro, acerto] = v.debitos;
    assert.equal(sinistro.valor_original, 1870.44);
    assert.equal(sinistro.pago_pela_diaria, 497.14);
    assert.equal(sinistro.falta_pagar, 1373.3);
    assert.equal(sinistro.abate_desde, "2026-10-06");
    assert.equal(acerto.falta_pagar, 10);
    assert.equal(acerto.observacoes, "troco não devolvido");
  });

  it("débito que veio do saldo de uma locação diz de qual", () => {
    const v = customerDebtsView({ ...ruan, transferredFrom: { d1: { rentalId: "r1", code: "LOC-4QENT6SO" } } });
    assert.equal(v.debitos[0].veio_do_saldo_da_locacao, "LOC-4QENT6SO");
    assert.equal("veio_do_saldo_da_locacao" in v.debitos[1], false);
  });
});
