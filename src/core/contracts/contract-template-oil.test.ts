import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { HandlebarsRenderer } from "../../infra/templates/handlebars-renderer.adapter";
import { contractText, textSaysCustomerPaysOil } from "./contract-review";

/**
 * O modelo base (o que o boot grava em produção) troca a cláusula de óleo
 * pela regra da locação — senão a revisão, que agora bloqueia, barraria
 * todo contrato de uma das duas regras.
 */
const base = readFileSync(join(process.cwd(), "docs", "contracts", "locacao-veiculo.base.html"), "utf8");
const render = (customerPaysOil: string) =>
  contractText(
    new HandlebarsRenderer().merge(base, {
      rental: { customerPaysOil },
      additionalDrivers: { list: [] },
    }),
  );

describe("modelo base: cláusula de óleo segue a regra da locação", () => {
  it("empresa arca: a troca de óleo é da LOCADORA", () => {
    assert.equal(textSaysCustomerPaysOil(render("")), false);
  });

  it("cliente cuida do óleo: a troca é do LOCATÁRIO, a cada 1.000 km", () => {
    const text = render("sim");
    assert.equal(textSaysCustomerPaysOil(text), true);
    assert.match(text, /troca do óleo do motor a cada 1\.000 km/);
  });
});
