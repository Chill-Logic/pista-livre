import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DocumentService } from "../documents/document.service";
import type { Note } from "./note.entity";
import type { CreateNoteData, NoteRepository } from "./note.repository";
import { NoteService } from "./note.service";

function memoryRepo(): NoteRepository & { rows: Note[] } {
  const rows: Note[] = [];
  let seq = 0;
  return {
    rows,
    async listByOwner(ownerType, ownerId) {
      return rows.filter((n) => n.ownerType === ownerType && n.ownerId === ownerId);
    },
    async listByOwners(owners) {
      return rows.filter((n) => owners.some((o) => o.type === n.ownerType && o.id === n.ownerId));
    },
    async findById(id) {
      return rows.find((n) => n.id === id) ?? null;
    },
    async byIds(ids) {
      return rows.filter((n) => ids.includes(n.id));
    },
    async create(data: CreateNoteData) {
      const note: Note = { ...data, id: `n${++seq}`, editedAt: null, createdAt: new Date() };
      rows.push(note);
      return note;
    },
    async update(id, data) {
      const note = rows.find((n) => n.id === id)!;
      Object.assign(note, data, { editedAt: new Date() });
      return note;
    },
    async delete(id) {
      rows.splice(rows.findIndex((n) => n.id === id), 1);
    },
  };
}

function fakeDocuments(opts: { failOn?: string } = {}) {
  const files: { ownerId: string; filename: string }[] = [];
  const service = {
    async attach(input: { ownerId: string; filename: string }) {
      if (input.filename === opts.failOn) throw new Error("upload falhou");
      files.push(input);
      return input;
    },
    async listByOwner(_type: string, ownerId: string) {
      return files.filter((f) => f.ownerId === ownerId);
    },
    async deleteByOwner(_type: string, ownerId: string) {
      for (let i = files.length - 1; i >= 0; i--) if (files[i].ownerId === ownerId) files.splice(i, 1);
    },
  };
  return { files, service: service as unknown as DocumentService };
}

const ana = { id: "u1", name: "Ana", role: "AGENT" };
const bia = { id: "u2", name: "Bia", role: "AGENT" };
const admin = { id: "u3", name: "Admin", role: "ADMIN" };
const file = (filename: string) => ({ filename, contentType: "image/png", body: Buffer.from("x") });

describe("NoteService", () => {
  it("needs a title, a text or a file", async () => {
    const svc = new NoteService(memoryRepo(), fakeDocuments().service);
    await assert.rejects(svc.create(ana, "RENTAL", "r1", { title: " ", body: "  " }));
    assert.equal((await svc.create(ana, "RENTAL", "r1", { title: "Só título" })).title, "Só título");
    const onlyFile = await svc.create(ana, "RENTAL", "r1", {}, [file("foto.png")]);
    assert.equal(onlyFile.body, "");
  });

  it("only the author or an admin edits and deletes", async () => {
    const svc = new NoteService(memoryRepo(), fakeDocuments().service);
    const note = await svc.create(ana, "RENTAL", "r1", { body: "Cliente pediu troca de pneu" });
    await assert.rejects(svc.update(bia, note.id, { body: "outra" }), /Só quem escreveu/);
    const edited = await svc.update(admin, note.id, { title: "Pneu", body: "trocado" });
    assert.equal(edited.title, "Pneu");
    assert.ok(edited.editedAt);
    await assert.rejects(svc.delete(bia, note.id));
    await svc.delete(ana, note.id);
    assert.equal((await svc.list("RENTAL", "r1")).length, 0);
  });

  it("undoes the note when a file fails", async () => {
    const repo = memoryRepo();
    const docs = fakeDocuments({ failOn: "b.pdf" });
    const svc = new NoteService(repo, docs.service);
    await assert.rejects(svc.create(ana, "RENTAL", "r1", { body: "x" }, [file("a.pdf"), file("b.pdf")]));
    assert.equal(repo.rows.length, 0);
    assert.equal(docs.files.length, 0);
  });

  it("a customer sees his own notes and those of his rentals", async () => {
    const svc = new NoteService(memoryRepo(), fakeDocuments().service);
    await svc.create(ana, "CUSTOMER", "c1", { body: "Prefere WhatsApp" });
    await svc.create(ana, "RENTAL", "r1", { body: "Pneu trocado" });
    await svc.create(ana, "RENTAL", "r9", { body: "Outro cliente" });
    const all = await svc.list("CUSTOMER", "c1", [{ type: "RENTAL", id: "r1" }]);
    assert.deepEqual(all.map((n) => n.body).sort(), ["Pneu trocado", "Prefere WhatsApp"]);
  });

  it("deleting the owner removes its notes and files", async () => {
    const repo = memoryRepo();
    const docs = fakeDocuments();
    const svc = new NoteService(repo, docs.service);
    await svc.create(ana, "RENTAL", "r1", { body: "x" }, [file("a.pdf")]);
    await svc.create(bia, "RENTAL", "r2", { body: "y" });
    await svc.deleteAllOf("RENTAL", "r1");
    assert.deepEqual(repo.rows.map((n) => n.ownerId), ["r2"]);
    assert.equal(docs.files.length, 0);
  });
});
