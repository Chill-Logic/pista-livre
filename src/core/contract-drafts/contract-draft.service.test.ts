import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DomainEvent } from "../shared/domain-events";
import type { ContractDraft } from "./contract-draft.entity";
import type { ContractDraftRepository, ContractDraftWrite } from "./contract-draft.repository";
import { ContractDraftService } from "./contract-draft.service";

class MemoryRepo implements ContractDraftRepository {
  rows = new Map<string, ContractDraft>();
  /** Runs once before the next saveIfVersion: someone else saving in between. */
  beforeSave?: () => void;

  async findById(id: string) {
    const row = this.rows.get(id);
    return row ? { ...row, history: [...row.history] } : null;
  }
  async findByRentalTemplate(rentalId: string, templateId: string) {
    const row = [...this.rows.values()].find((r) => r.rentalId === rentalId && r.templateId === templateId);
    return row ? this.findById(row.id) : null;
  }
  async createOrGet(rentalId: string, templateId: string, data: ContractDraftWrite) {
    const id = `d${this.rows.size + 1}`;
    const now = new Date();
    this.rows.set(id, {
      id, rentalId, templateId, partnerContractId: null, partnerInstrumentId: null, html: data.html, version: 1, updatedVia: data.via,
      updatedByUserId: data.userId, history: data.history, createdAt: now, updatedAt: now,
    });
    return (await this.findById(id))!;
  }
  async saveIfVersion(id: string, expectedVersion: number, data: ContractDraftWrite) {
    const hook = this.beforeSave;
    this.beforeSave = undefined;
    hook?.();
    const row = this.rows.get(id);
    if (!row || row.version !== expectedVersion) return null;
    this.rows.set(id, {
      ...row, html: data.html, version: row.version + 1, updatedVia: data.via,
      updatedByUserId: data.userId, history: data.history, updatedAt: new Date(),
    });
    return this.findById(id);
  }
  async findByRental(rentalId: string) {
    return [...this.rows.values()].filter((r) => r.rentalId === rentalId);
  }
  async deleteByRental(rentalId: string) {
    for (const [id, row] of this.rows) if (row.rentalId === rentalId) this.rows.delete(id);
  }
  async findByPartnerContract(partnerContractId: string) {
    const row = [...this.rows.values()].find((r) => r.partnerContractId === partnerContractId);
    return row ? this.findById(row.id) : null;
  }
  async createOrGetForPartnerContract(partnerContractId: string, data: ContractDraftWrite) {
    const id = `p${this.rows.size + 1}`;
    const now = new Date();
    this.rows.set(id, {
      id, rentalId: null, templateId: null, partnerContractId, partnerInstrumentId: null, html: data.html, version: 1, updatedVia: data.via,
      updatedByUserId: data.userId, history: data.history, createdAt: now, updatedAt: now,
    });
    return (await this.findById(id))!;
  }
  async findByPartnerInstrument(partnerInstrumentId: string) {
    const row = [...this.rows.values()].find((r) => r.partnerInstrumentId === partnerInstrumentId);
    return row ? this.findById(row.id) : null;
  }
  async createOrGetForPartnerInstrument(partnerInstrumentId: string, data: ContractDraftWrite) {
    const id = `i${this.rows.size + 1}`;
    const now = new Date();
    this.rows.set(id, {
      id, rentalId: null, templateId: null, partnerContractId: null, partnerInstrumentId, html: data.html, version: 1,
      updatedVia: data.via, updatedByUserId: data.userId, history: data.history, createdAt: now, updatedAt: now,
    });
    return (await this.findById(id))!;
  }
}

function setup(template = "<p>Aluguel de R$ 450</p>") {
  const repo = new MemoryRepo();
  const events: DomainEvent[] = [];
  const service = new ContractDraftService(
    repo,
    { publish: (e) => events.push(e) },
    async () => template,
    async () => {},
    (html) => html.trim(),
  );
  return { repo, events, service };
}

const ai = { via: "mcp" as const, userId: "u1" };
const editor = { via: "editor" as const, userId: "u1" };

describe("ContractDraftService", () => {
  it("rebuilds the rental's drafts when the parties change (old text undoable)", async () => {
    let template = "<p>Aluguel</p>";
    const repo = new MemoryRepo();
    const service = new ContractDraftService(repo, { publish: () => {} }, async () => template, async () => {}, (h) => h.trim());
    const d = await service.open("r1", "t1", editor);
    await service.save(d.id, "<p>Aluguel editado</p>", 1, editor);
    template = "<p>Aluguel</p><p>CONDUTOR ADICIONAL</p>";
    assert.equal(await service.rebuildForRental("r1", { via: "template", userId: "u1" }), 1);
    const rebuilt = await service.get(d.id);
    assert.equal(rebuilt.html, "<p>Aluguel</p><p>CONDUTOR ADICIONAL</p>");
    assert.ok(rebuilt.history.some((r) => r.html === "<p>Aluguel editado</p>"));
    assert.equal(await service.rebuildForRental("r1", { via: "template", userId: "u1" }), 0);
  });

  it("opens once per rental + template, from the template", async () => {
    const { service } = setup();
    const a = await service.open("r1", "t1", editor);
    const b = await service.open("r1", "t1", editor);
    assert.equal(a.id, b.id);
    assert.equal(a.html, "<p>Aluguel de R$ 450</p>");
    assert.equal(a.version, 1);
  });

  it("refuses a save made on an old version", async () => {
    const { service } = setup();
    const d = await service.open("r1", "t1", editor);
    await service.save(d.id, "<p>v2</p>", 1, editor);
    await assert.rejects(service.save(d.id, "<p>outra aba</p>", 1, editor), { code: "CONFLICT" });
  });

  it("re-applies a tool edit when a person saved in between", async () => {
    const { repo, service, events } = setup("<p>A</p><p>B</p>");
    const d = await service.open("r1", "t1", editor);
    repo.beforeSave = () => {
      const row = repo.rows.get(d.id)!;
      repo.rows.set(d.id, { ...row, html: "<p>A</p><p>B</p><p>C</p>", version: row.version + 1 });
    };
    const saved = await service.edit(d.id, (html) => html.replace("<p>A</p>", "<p>A2</p>"), ai);
    assert.equal(saved.html, "<p>A2</p><p>B</p><p>C</p>");
    assert.equal(saved.updatedVia, "mcp");
    assert.equal(events.at(-1)?.type, "contract_draft.updated");
  });

  it("undoes the last change, whoever made it", async () => {
    const { service } = setup();
    const d = await service.open("r1", "t1", editor);
    const edited = await service.edit(d.id, (h) => h.replace("450", "480"), ai);
    assert.equal(edited.history.length, 1);
    const back = await service.undo(d.id, edited.version, editor);
    assert.equal(back.html, "<p>Aluguel de R$ 450</p>");
    assert.equal(back.history.length, 0);
    await assert.rejects(service.undo(d.id, back.version, editor), { code: "VALIDATION_ERROR" });
  });

  it("keeps one revision per typing session in the editor", async () => {
    const { service } = setup();
    const d = await service.open("r1", "t1", editor);
    const a = await service.save(d.id, "<p>x</p>", 1, editor);
    const b = await service.save(d.id, "<p>xy</p>", a.version, editor);
    assert.equal(b.history.length, 1, "the template text, once");
    const c = await service.edit(d.id, () => "<p>da IA</p>", ai);
    assert.equal(c.history.length, 2);
  });

  it("refuses an edit that would empty the contract", async () => {
    const { service } = setup();
    const d = await service.open("r1", "t1", editor);
    await assert.rejects(service.edit(d.id, () => "   ", ai), { code: "VALIDATION_ERROR" });
  });
});

describe("rascunho do contrato de parceiro", () => {
  function partnerSetup() {
    const repo = new MemoryRepo();
    let locked = false;
    const service = new ContractDraftService(
      repo,
      { publish: () => {} },
      async () => "<p>locação</p>",
      async () => {},
      (html) => html.trim(),
      async (id) => `<p>Contrato ${id}: repasse de R$ 1.000</p>`,
      async () => {
        if (locked) throw new Error("enviado ao parceiro");
      },
    );
    return { repo, service, lock: () => (locked = true) };
  }

  it("abre do texto-base com os termos e devolve o mesmo nas próximas vezes", async () => {
    const { service } = partnerSetup();
    const a = await service.openForPartnerContract("c1", ai);
    const b = await service.openForPartnerContract("c1", ai);
    assert.equal(a.id, b.id);
    assert.equal(a.partnerContractId, "c1");
    assert.equal(a.html, "<p>Contrato c1: repasse de R$ 1.000</p>");
  });

  it("a IA edita direto enquanto é rascunho; depois de enviado, trava", async () => {
    const { service, lock } = partnerSetup();
    const draft = await service.openForPartnerContract("c1", ai);
    const edited = await service.edit(draft.id, (h) => h.replace("1.000", "1.200"), ai);
    assert.match(edited.html, /1\.200/);
    lock();
    await assert.rejects(() => service.edit(draft.id, (h) => h.replace("1.200", "900"), ai), /enviado/);
  });

  it("recomeçar volta ao texto-base do contrato de parceiro", async () => {
    const { service } = partnerSetup();
    const draft = await service.openForPartnerContract("c1", ai);
    const edited = await service.edit(draft.id, (h) => `${h}<p>extra</p>`, ai);
    const reset = await service.reset(edited.id, edited.version, ai);
    assert.equal(reset.html, "<p>Contrato c1: repasse de R$ 1.000</p>");
  });
});
