import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { publicContact, type QuestionnaireSession } from "./questionnaire.entity";
import type { CreateQuestionnaireSessionData } from "./questionnaire.repository";
import { QuestionnaireService } from "./questionnaire.service";

const victim = { id: "lead-1", name: "Rafael Rodrigues", phone: "21987654321", email: "rafael@x.com", isTest: false };

function build(existingLive: Partial<QuestionnaireSession> | null) {
  const created: CreateQuestionnaireSessionData[] = [];
  const sessions = {
    create: async (data: CreateQuestionnaireSessionData) => {
      created.push(data);
      return { id: `s${created.length}`, step: "QUALIFICATION", draft: null, ...data, prefill: data.prefill ?? null } as unknown as QuestionnaireSession;
    },
    findLatestByLead: async () =>
      existingLive
        ? ({ id: "live", token: "VICTIM-TOKEN", leadId: victim.id, submittedAt: null, expiresAt: new Date(Date.now() + 1e9), prefill: null, ...existingLive } as QuestionnaireSession)
        : null,
  };
  const crm = {
    resolveLink: async () => null,
    isTestCampaign: async () => false,
    findOpenLeadByContact: async () => victim,
    recordPublicReturn: async () => victim,
    getLead: async () => victim,
  };
  const companies = { getCurrent: async () => ({ id: "c1" }) };
  const service = new QuestionnaireService(
    sessions as never, crm as never, {} as never, {} as never, {} as never, {} as never, companies as never,
  );
  return { service, created };
}

const typed = { name: "Rafael Qualquer", phone: "21987654321", email: null, first: {}, last: {} } as never;

describe("quem volta pelo formulário público", () => {
  it("nunca recebe a sessão viva do lead (o link que a equipe mandou)", async () => {
    const { service, created } = build({});
    const session = await service.startPublic(typed);
    assert.notEqual(session.token, "VICTIM-TOKEN");
    assert.equal(created.length, 1);
    assert.equal(created[0].leadId, victim.id);
  });

  it("a página mostra só o que ele digitou, não o nome completo/e-mail do lead", async () => {
    const { service } = build(null);
    const session = await service.startPublic(typed);
    const contact = publicContact(session, victim);
    assert.equal(contact.name, "Rafael Qualquer");
    assert.equal(contact.email, null);
  });

  it("link aberto pela equipe (sem prefill) continua mostrando o lead", () => {
    const staffSession = { prefill: null } as QuestionnaireSession;
    assert.deepEqual(publicContact(staffSession, victim), {
      name: victim.name, phone: victim.phone, email: victim.email,
    });
  });
});
