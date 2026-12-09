import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PartnerContract, PartnerContractInstrument, PartnerContractVersion } from "./partner.entity";
import { partnerContractBody, type PartnerContractDocVars } from "./partner-contract-template";
import { partnerInstrumentBody } from "./partner-instrument-template";
import { PartnerProposalService } from "./partner-proposal.service";

const contract = {
  id: "c1",
  code: "PAR-ITALO",
  partnerId: "p1",
  type: "INVESTMENT",
  status: "DRAFT",
  contributionType: "ASSETS",
  contributionAmount: null,
  contributionDate: null,
  shareBase: null,
  sharePercent: null,
  adminFeePercent: 5,
  adminFeeFixed: null,
  payoutMode: "FIXED",
  fixedPayout: 1000,
  maintenanceFeePercent: 0,
  maintenanceMode: "COST_SHARE",
  payoutFrequency: "MONTHLY",
  payoutDay: 10,
  payoutWeekday: null,
  costs: { maintenance: "COMPANY", insurance: "COMPANY", tracker: "COMPANY", taxes: "PARTNER", fines: "RENTER" },
  startDate: "2026-12-01",
  endDate: null,
  notes: null,
  calculatorScenario: null,
  documentId: null,
  documentGeneratedAt: null,
  acceptedVersionId: null,
  vehicles: [
    { id: "l1", contractId: "c1", vehicleId: "v1", acquisitionValue: 15000, offerWeekly: null, offerMonthly: 1800, offerRate: 1800, offerRatePeriod: "MONTHLY", joinedAt: "2026-12-01", leftAt: null },
  ],
  createdAt: new Date(),
} as PartnerContract;

const vars: PartnerContractDocVars = {
  company: { legalName: "Pista Livre", cnpj: "00", address: "Rua", zip: "0", representative: "Rep", city: "Goiânia" } as PartnerContractDocVars["company"],
  partner: { id: "p1", name: "Italo", documentType: "CPF", document: "12345678901", email: "i@x" } as PartnerContractDocVars["partner"],
  contract,
  vehicles: [
    { brandModel: "Honda CG", year: 2025, color: null, plate: "ABC1D23", chassis: "X", renavam: "Y", acquisitionValue: 15000, offerRate: 1800, offerRatePeriod: "MONTHLY", joinedAt: "2026-12-01" },
    { brandModel: "Honda CG", year: 2025, color: null, plate: "ABC1D24", chassis: "Z", renavam: "W", acquisitionValue: 15500, offerRate: 1800, offerRatePeriod: "MONTHLY", joinedAt: "2026-12-01" },
  ],
};

describe("termo de reconhecimento de aporte", () => {
  it("reconhece o valor pago por veículo e o total, e cita o contrato", () => {
    const html = partnerInstrumentBody({ kind: "CONTRIBUTION_TERM", title: null }, vars);
    assert.match(html, /TERMO DE RECONHECIMENTO DE APORTE/);
    assert.match(html, /código PAR-ITALO/);
    assert.match(html, /R\$\s?30\.500,00/);
    assert.match(html, /não à restituição em dinheiro/);
  });

  it("o contrato cita o termo na rescisão quando ele existe", () => {
    assert.doesNotMatch(partnerContractBody(vars), /Termo de Reconhecimento/);
    assert.match(partnerContractBody({ ...vars, instruments: ["CONTRIBUTION_TERM"] }), /nos termos do Termo de Reconhecimento/);
  });
});

describe("proposta e assinatura levam os documentos do contrato", () => {
  function setup(instruments: PartnerContractInstrument[]) {
    const versions: PartnerContractVersion[] = [];
    const signatureCalls: { documentId: string; attachedDocumentIds?: string[] }[] = [];
    const repo = {
      findContract: async () => contract,
      findById: async () => vars.partner,
      listVersions: async () => versions,
      listInstruments: async () => instruments,
      withdrawPending: async () => 0,
      createVersion: async (data: Omit<PartnerContractVersion, "id" | "number" | "status">) => {
        const v = { ...data, id: `v${versions.length + 1}`, number: versions.length + 1, status: "ACCEPTED", signatureRequestId: null } as PartnerContractVersion;
        versions.push(v);
        return v;
      },
      findVersion: async (id: string) => versions.find((v) => v.id === id) ?? null,
      setVersionSignature: async () => undefined,
      decideVersion: async (id: string, from: string, data: Partial<PartnerContractVersion>) => {
        const v = versions.find((x) => x.id === id);
        if (!v || v.status !== from) return false;
        Object.assign(v, data);
        return true;
      },
      supersedeAccepted: async () => undefined,
      setAcceptedVersion: async () => undefined,
    };
    const documents = {
      generate: async () => ({ ...contract, documentId: "doc-contrato" }),
      generateInstrument: async (id: string) => ({ ...instruments.find((i) => i.id === id)!, documentId: `doc-${id}` }),
    };
    const signatures = {
      createForDocument: async (input: { documentId: string; attachedDocumentIds?: string[] }) => {
        signatureCalls.push(input);
        return { id: "sig1" };
      },
      setSigners: async () => undefined,
    };
    const service = new PartnerProposalService(
      repo as never,
      documents as never,
      signatures as never,
      async (id) => `<p>texto do ${id}</p>`,
    );
    return { service, versions, signatureCalls };
  }

  it("a versão congela o termo com o PDF dele, e o pedido de assinatura leva os dois PDFs", async () => {
    const term: PartnerContractInstrument = { id: "t1", contractId: "c1", kind: "CONTRIBUTION_TERM", title: null, documentId: null, documentGeneratedAt: null, createdAt: new Date() };
    const t = setup([term]);
    const version = await t.service.propose("c1", "<p>contrato</p>", "u1");
    assert.deepEqual(version.attachments, [
      { kind: "CONTRIBUTION_TERM", title: "Termo de reconhecimento de aporte e transferência dos bens", bodyHtml: "<p>texto do t1</p>", documentId: "doc-t1" },
    ]);
    await t.service.requestSignature("c1", version.id, "u1");
    assert.deepEqual(t.signatureCalls, [
      { documentId: "doc-contrato", attachedDocumentIds: ["doc-t1"], name: "Contrato PAR-ITALO (versão 1) — Italo", createdByUserId: "u1" },
    ]);
  });

  it("versão enviada vai direto para assinatura, aceita pela locadora, com os dois PDFs", async () => {
    const term: PartnerContractInstrument = { id: "t1", contractId: "c1", kind: "CONTRIBUTION_TERM", title: null, documentId: null, documentGeneratedAt: null, createdAt: new Date() };
    const t = setup([term]);
    const version = await t.service.propose("c1", "<p>contrato</p>", "u1");
    version.status = "PROPOSED";
    assert.equal(await t.service.acceptByCompanyAndSign("c1", version.id, "u1"), "sig1");
    assert.equal(version.status, "ACCEPTED");
    assert.match(version.decisionNote ?? "", /Aceita pela locadora/);
    assert.deepEqual(t.signatureCalls[0]?.attachedDocumentIds, ["doc-t1"]);
    await assert.rejects(t.service.acceptByCompanyAndSign("c1", version.id, "u1"), /aguardando o parceiro/);
  });

  it("sem documentos extras, nada muda", async () => {
    const t = setup([]);
    const version = await t.service.propose("c1", "<p>contrato</p>", "u1");
    assert.deepEqual(version.attachments, []);
  });
});

describe("outro termo (livre, com nome)", () => {
  function service(type: "INVESTMENT" | "MANAGEMENT") {
    const rows: PartnerContractInstrument[] = [];
    const repo = {
      findContract: async () => ({ ...contract, type }),
      listVersions: async () => [],
      listInstruments: async () => rows,
      addInstrument: async (contractId: string, kind: PartnerContractInstrument["kind"], title: string | null) => {
        const row = { id: `i${rows.length + 1}`, contractId, kind, title, documentId: null, documentGeneratedAt: null, createdAt: new Date() };
        rows.push(row);
        return row;
      },
    };
    return { rows, svc: new PartnerProposalService(repo as never, {} as never, {} as never) };
  }

  it("pede nome, aceita vários e recusa nome repetido", async () => {
    const { rows, svc } = service("MANAGEMENT");
    await assert.rejects(svc.addInstrument("c1", "CUSTOM", "  "), /Dê um nome/);
    await svc.addInstrument("c1", "CUSTOM", "Aditivo de reajuste");
    await svc.addInstrument("c1", "CUSTOM", "Termo de entrega do veículo");
    await assert.rejects(svc.addInstrument("c1", "CUSTOM", "aditivo de REAJUSTE"), /Já existe um termo com esse nome/);
    assert.deepEqual(rows.map((r) => r.title), ["Aditivo de reajuste", "Termo de entrega do veículo"]);
  });

  it("o termo de aporte continua um só, no investimento e na administração", async () => {
    const inv = service("INVESTMENT");
    const a = await inv.svc.addInstrument("c1", "CONTRIBUTION_TERM");
    const b = await inv.svc.addInstrument("c1", "CONTRIBUTION_TERM");
    assert.equal(a.id, b.id);
    assert.equal(inv.rows.length, 1);
    const adm = service("MANAGEMENT");
    await adm.svc.addInstrument("c1", "CONTRIBUTION_TERM");
    assert.deepEqual(adm.rows.map((r) => r.kind), ["CONTRIBUTION_TERM"]);
  });

  it("na administração, o termo e o contrato falam em ADMINISTRADORA e PROPRIETÁRIO e a rescisão cita o termo", () => {
    const admVars: PartnerContractDocVars = {
      ...vars,
      contract: { ...contract, type: "MANAGEMENT", contributionType: null },
      vehicles: vars.vehicles.map((v) => ({ ...v, titledToCompany: true })),
    };
    const term = partnerInstrumentBody({ kind: "CONTRIBUTION_TERM", title: null }, admVars);
    assert.match(term, /<strong>ADMINISTRADORA:<\/strong>/);
    assert.match(term, /<strong>PROPRIETÁRIO:<\/strong> Italo/);
    assert.match(term, /feitos diretamente pelo PROPRIETÁRIO/);
    assert.doesNotMatch(term, /\bPARCEIRO\b|\bEMPRESA\b/);
    const body = partnerContractBody({ ...admVars, instruments: ["CONTRIBUTION_TERM"] });
    assert.match(body, /CONTRATO DE ADMINISTRAÇÃO DE VEÍCULOS/);
    assert.match(body, /nos termos do Termo de Reconhecimento de Aporte/);
    assert.doesNotMatch(partnerContractBody(admVars), /Termo de Reconhecimento de Aporte/);
  });

  it("o texto-base do termo livre traz o nome, as partes e o contrato", () => {
    const html = partnerInstrumentBody({ kind: "CUSTOM", title: "Aditivo de reajuste" }, vars);
    assert.match(html, /<h1>ADITIVO DE REAJUSTE<\/h1>/);
    assert.match(html, /<strong>PARCEIRO:<\/strong> Italo/);
    assert.match(html, /código PAR-ITALO/);
    assert.match(html, /\[Escreva aqui o conteúdo do termo\.\]/);
  });
});
