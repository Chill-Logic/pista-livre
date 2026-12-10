import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AttachDocumentInput, DocumentService } from "../documents/document.service";
import type { Inspection } from "./inspection.entity";
import type {
  CreateCompleteInspectionData,
  InspectionRepository,
} from "./inspection.repository";
import { InspectionService, type CreateInspectionInput } from "./inspection.service";

function fakeDocuments(failOnUpload?: number) {
  const uploaded: string[] = [];
  const discarded: string[] = [];
  let n = 0;
  const docs = {
    storeFile: async (input: AttachDocumentInput) => {
      n++;
      if (n === failOnUpload) throw new Error("bucket down");
      const storageKey = `inspection/${input.ownerId}/outros/${input.filename}`;
      uploaded.push(storageKey);
      return {
        ownerType: input.ownerType,
        ownerId: input.ownerId,
        categoryId: null,
        filename: input.filename,
        contentType: input.contentType,
        size: input.body.byteLength,
        storageKey,
        url: storageKey,
      };
    },
    discardStoredFiles: async (keys: string[]) => {
      discarded.push(...keys);
    },
  };
  return { documents: docs as unknown as DocumentService, uploaded, discarded };
}

function fakeRepo(fail = false) {
  const written: CreateCompleteInspectionData[] = [];
  const repo = {
    createComplete: async (data: CreateCompleteInspectionData) => {
      if (fail) throw new Error("db down");
      written.push(data);
      return data.inspection.id;
    },
    findById: async (id: string) =>
      ({ id, items: [] }) as unknown as Inspection,
  };
  return { repo: repo as unknown as InspectionRepository, written };
}

const input: CreateInspectionInput = {
  vehicleId: "v1",
  type: "FULL" as CreateInspectionInput["type"],
  performedBy: "LESSOR",
  mileage: 1200,
  photos: [
    { key: "frente", label: "Frente", filename: "a.jpg", contentType: "image/jpeg", body: Buffer.from("a") },
    { key: "tras", label: "Trás", filename: "b.jpg", contentType: "image/jpeg", body: Buffer.from("b") },
  ],
  checks: [{ key: "pneu", label: "Pneu ok", value: true }],
};

describe("criar vistoria", () => {
  it("sobe as fotos e grava tudo numa chamada só (uma transação)", async () => {
    const docs = fakeDocuments();
    const db = fakeRepo();
    const created = await new InspectionService(db.repo, docs.documents).create(input);

    assert.equal(db.written.length, 1);
    const data = db.written[0];
    assert.equal(data.inspection.id, created.id);
    // Photos were uploaded under the SAME id the inspection is written with.
    assert.ok(data.photos.every((p) => p.document.ownerId === data.inspection.id));
    assert.deepEqual(
      [...data.photos.map((p) => p.item.position), ...data.checks.map((c) => c.position)],
      [0, 1, 2],
    );
    assert.equal(data.inspection.mileage, 1200);
    assert.deepEqual(docs.discarded, []);
  });

  it("banco falha depois do upload → apaga os arquivos que subiram", async () => {
    const docs = fakeDocuments();
    const db = fakeRepo(true);
    await assert.rejects(new InspectionService(db.repo, docs.documents).create(input), /db down/);
    assert.equal(docs.uploaded.length, 2);
    assert.deepEqual(docs.discarded, docs.uploaded);
  });

  it("upload falha → nada no banco e o que já subiu é apagado", async () => {
    const docs = fakeDocuments(2);
    const db = fakeRepo();
    await assert.rejects(new InspectionService(db.repo, docs.documents).create(input), /bucket down/);
    assert.equal(db.written.length, 0);
    assert.deepEqual(docs.discarded, docs.uploaded);
    assert.equal(docs.uploaded.length, 1);
  });
});
