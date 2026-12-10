import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ContractService } from "./contract.service";

/** A ContractService with only what finalize touches (review passes). */
function setup(createFails: boolean) {
  const deleted: string[] = [];
  const service = Object.create(ContractService.prototype) as ContractService;
  Object.assign(service, {
    templates: { findById: async () => ({ id: "t1", version: 1 }) },
    buildVariables: async () => ({}),
    mergeSignatures: () => "",
    review: async () => ({ summary: [], issues: [], ai: { findings: [] } }),
    htmlPdf: { fromHtml: async () => Buffer.from("pdf") },
    docCategories: { listByOwnerType: async () => [] },
    rentals: { findById: async () => ({ code: "LOC-1", customer: { name: "Ana", document: null } }) },
    documents: {
      attach: async () => ({ id: "doc1" }),
      delete: async (id: string) => void deleted.push(id),
    },
    contracts: {
      create: async (data: object) => {
        if (createFails) throw new Error("db down");
        return { id: "c1", ...data };
      },
    },
  });
  return { service, deleted };
}

describe("gerar contrato", () => {
  const input = { rentalId: "r1", templateId: "t1", editedHtml: "<p>texto</p>" };

  it("se o contrato não grava, o PDF gerado sai junto (sem documento órfão)", async () => {
    const { service, deleted } = setup(true);
    await assert.rejects(service.finalize(input), /db down/);
    assert.deepEqual(deleted, ["doc1"]);
  });

  it("gravou: o PDF fica", async () => {
    const { service, deleted } = setup(false);
    const c = await service.finalize(input);
    assert.equal(c.documentId, "doc1");
    assert.deepEqual(deleted, []);
  });
});
