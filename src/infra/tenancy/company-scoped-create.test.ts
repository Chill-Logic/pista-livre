import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { COMPANY_SCOPED_MODELS, withCompany } from "./company-scoped-create";

describe("companyId em toda criação", () => {
  it("preenche quando falta e respeita o que veio (null inclusive)", () => {
    assert.deepEqual(withCompany({ name: "A" }, "co1"), { name: "A", companyId: "co1" });
    assert.deepEqual(withCompany({ name: "A", companyId: "co2" }, "co1"), { name: "A", companyId: "co2" });
    assert.deepEqual(withCompany({ name: "A", companyId: null }, "co1"), { name: "A", companyId: null });
    assert.deepEqual(withCompany([{ a: 1 }, { a: 2, companyId: "x" }], "co1"), [{ a: 1, companyId: "co1" }, { a: 2, companyId: "x" }]);
  });

  it("vale para as tabelas de escopo de empresa, não para as outras", () => {
    for (const m of ["Customer", "Rental", "Payment", "Lead", "Note", "Expense"]) assert.ok(COMPANY_SCOPED_MODELS.has(m), m);
    // Integration exige o companyId (sempre informado); Brand não tem a coluna.
    assert.equal(COMPANY_SCOPED_MODELS.has("Integration"), false);
    assert.equal(COMPANY_SCOPED_MODELS.has("Brand"), false);
  });
});
