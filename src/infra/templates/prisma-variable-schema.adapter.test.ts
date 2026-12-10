import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { Prisma } from "@prisma/client";
import { CONTRACT_CATALOG } from "@/core/contracts/contract-variables";
import { catalogKeys, describeCatalog } from "@/core/contracts/variable-catalog";
import type { VariableModel } from "@/core/ports/variable-schema.port";
import { PROPOSAL_CATALOG } from "@/core/proposals/proposal-variables";
import { PrismaVariableSchema } from "./prisma-variable-schema.adapter";
import { TEMPLATE_VARIABLE_ALLOWLIST } from "./template-variable-allowlist";

const MODELS = Object.keys(TEMPLATE_VARIABLE_ALLOWLIST) as VariableModel[];
const schema = new PrismaVariableSchema();
const root = process.cwd();

/** `{{customer.name}}`, `{{#if rental.customerPaysOil}}`, `{{#each caution.installments}}`… */
function templateRefs(text: string): string[] {
  const refs = new Set<string>();
  for (const m of text.matchAll(/\{\{\{?\s*(?:[#/](?:if|unless|each|with)\s+)?([a-zA-Z]+\.[a-zA-Z.]+)/g)) {
    if (!m[1].startsWith("this.")) refs.add(m[1]);
  }
  return [...refs];
}

describe("template variable allowlist", () => {
  it("never exposes secrets, tokens or plumbing", () => {
    const forbidden = /(hash|token|secret|password|^id$|Id$|^slug$|createdAt|updatedAt|lastLoginAt|^isTest$|excludeFromMetrics|autoBilling|^pwa|asaas)/i;
    for (const model of MODELS) {
      const leaked = schema.fields(model).map((f) => f.name).filter((n) => forbidden.test(n));
      assert.deepEqual(leaked, [], `${model} leaks ${leaked.join(", ")}`);
    }
  });

  it("a new column is NOT exposed by default", () => {
    for (const model of MODELS) {
      const allowed = new Set(TEMPLATE_VARIABLE_ALLOWLIST[model]);
      for (const f of schema.fields(model)) assert.ok(allowed.has(f.name), `${model}.${f.name}`);
    }
  });

  it("every allowlisted column exists in the schema (no typo, no dropped column)", () => {
    for (const model of MODELS) {
      const meta = Prisma.dmmf.datamodel.models.find((m) => m.name === model);
      const columns = new Set(meta?.fields.map((f) => f.name));
      for (const name of TEMPLATE_VARIABLE_ALLOWLIST[model]) {
        assert.ok(columns.has(name), `${model}.${name} is not a column`);
      }
    }
  });

  it("covers every variable the base contract template uses", () => {
    const html = ["locacao-veiculo.base.html", "caucao.variantes.html"]
      .map((f) => readFileSync(join(root, "docs", "contracts", f), "utf8"))
      .join("\n");
    const keys = new Set(catalogKeys(describeCatalog(CONTRACT_CATALOG, schema)));
    const refs = templateRefs(html);
    assert.ok(refs.length > 30, "template refs were not extracted");
    assert.deepEqual(refs.filter((r) => !keys.has(r)), []);
  });

  it("covers every variable the base proposal template (seed-config) uses", () => {
    const seed = readFileSync(join(root, "prisma", "seed-config.ts"), "utf8");
    const keys = new Set(catalogKeys(describeCatalog(PROPOSAL_CATALOG, schema)));
    const refs = templateRefs(seed);
    assert.ok(refs.includes("proposal.rate"), "proposal refs were not extracted");
    assert.deepEqual(refs.filter((r) => !keys.has(r)), []);
  });

  it("keeps the raw columns templates may already print", () => {
    const keys = new Set(catalogKeys(describeCatalog(CONTRACT_CATALOG, schema)));
    for (const k of ["customer.birthDate", "customer.status", "rental.code", "rental.handoverAt", "company.pixKey", "company.whatsapp", "policy.kmOnMaintenance"]) {
      assert.ok(keys.has(k), k);
    }
  });
});
