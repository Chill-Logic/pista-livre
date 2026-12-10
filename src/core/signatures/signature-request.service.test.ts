import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DocumentService } from "../documents/document.service";
import type { ContractSigningService } from "../contracts/contract-signing.service";
import type { EventBus } from "../ports/event-bus.port";
import type {
  SendForSignatureInput,
  SendForSignatureResult,
  SignatureProvider,
  SignatureReadPort,
} from "../ports/signature-provider.port";
import { SENDING_LOCK_MS, type SignatureRequest } from "./signature-request.entity";
import type { SignatureRequestRepository } from "./signature-request.repository";
import { SignatureRequestService } from "./signature-request.service";

function draft(over: Partial<SignatureRequest> = {}): SignatureRequest {
  const now = new Date();
  return {
    id: "req1",
    documentId: "doc1",
    attachedDocumentIds: [],
    name: "Contrato",
    status: "DRAFT",
    source: "SYSTEM",
    message: null,
    deadlineAt: null,
    remindInterval: 3,
    autoClose: true,
    provider: null,
    externalId: null,
    externalDocumentId: null,
    sentAt: null,
    signedAt: null,
    createdByUserId: null,
    createdAt: now,
    updatedAt: now,
    signers: [
      {
        id: "s1",
        requestId: "req1",
        name: "Fulano",
        documentation: null,
        email: "fulano@example.com",
        phone: null,
        order: 1,
        role: "LESSEE",
        notify: "EMAIL",
        status: "PENDING",
        customerId: null,
        userId: null,
        externalId: null,
        signedAt: null,
        createdAt: now,
      },
    ],
    ...over,
  };
}

/** In-memory repo: `claimForSending` is the same conditional update the DB does. */
function fakeRepo(initial: SignatureRequest) {
  let row = structuredClone(initial);
  const repo = {
    findById: async () => structuredClone(row),
    claimForSending: async (_id: string, staleBefore: Date) => {
      const claimable =
        row.status === "DRAFT" ||
        (row.status === "SENDING" && row.updatedAt < staleBefore);
      if (!claimable) return null;
      row = { ...row, status: "SENDING", updatedAt: new Date() };
      return structuredClone(row);
    },
    releaseToDraft: async () => {
      if (row.status === "SENDING") row = { ...row, status: "DRAFT" };
      return structuredClone(row);
    },
    setEnvelope: async (_id: string, provider: string, externalId: string) => {
      row = { ...row, provider, externalId };
    },
    markSent: async (
      _id: string,
      data: { externalId: string; externalDocumentId: string | null },
    ) => {
      row = {
        ...row,
        status: "SENT",
        externalId: data.externalId,
        externalDocumentId: data.externalDocumentId,
      };
      return structuredClone(row);
    },
    setStatus: async (_id: string, status: SignatureRequest["status"]) => {
      row = { ...row, status };
      return structuredClone(row);
    },
  };
  return { repo: repo as unknown as SignatureRequestRepository, current: () => row };
}

const documents = {
  findById: async (id: string) => ({ id, storageKey: `k/${id}`, filename: `${id}.pdf` }),
  readFile: async () => Buffer.from("%PDF"),
} as unknown as DocumentService;
const events: EventBus = { publish: () => undefined } as unknown as EventBus;

function service(
  repo: SignatureRequestRepository,
  send: (input: SendForSignatureInput) => Promise<SendForSignatureResult>,
) {
  const provider = { send } as unknown as SignatureProvider;
  return new SignatureRequestService(
    repo,
    documents,
    provider,
    {} as SignatureReadPort,
    events,
    {} as ContractSigningService,
  );
}

const ok: SendForSignatureResult = {
  externalId: "env1",
  documentExternalId: "pdoc1",
  signerExternalIds: ["psig1"],
};

describe("envio para assinatura", () => {
  it("clique duplo: só um envio chega ao provedor, o outro recebe 409", async () => {
    const { repo, current } = fakeRepo(draft());
    let calls = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const svc = service(repo, async () => {
      calls++;
      await gate;
      return ok;
    });

    const first = svc.send("req1");
    // The first click already holds SENDING when the second arrives.
    await new Promise((r) => setImmediate(r));
    await assert.rejects(svc.send("req1"), { code: "CONFLICT" });
    release();
    await first;

    assert.equal(calls, 1);
    assert.equal(current().status, "SENT");
  });

  it("falha do provedor devolve a rascunho com erro claro e guarda o envelope", async () => {
    const { repo, current } = fakeRepo(draft());
    const svc = service(repo, async (input) => {
      await input.onEnvelopeCreated?.("env-half");
      throw Object.assign(new Error("Clicksign (500): boom"), {
        code: "VALIDATION_ERROR",
        httpStatus: 422,
      });
    });

    await assert.rejects(svc.send("req1"), (error: Error & { code?: string }) => {
      assert.equal(error.code, "VALIDATION_ERROR");
      assert.match(error.message, /voltou para rascunho/);
      assert.match(error.message, /boom/);
      return true;
    });
    assert.equal(current().status, "DRAFT");
    assert.equal(current().externalId, "env-half");
  });

  it("nova tentativa passa o envelope da tentativa anterior ao provedor", async () => {
    const { repo, current } = fakeRepo(draft({ externalId: "env-half", provider: "clicksign" }));
    let seen: string | undefined;
    const svc = service(repo, async (input) => {
      seen = input.existingEnvelopeId;
      return { ...ok, externalId: "env-half" };
    });

    await svc.send("req1");
    assert.equal(seen, "env-half");
    assert.equal(current().status, "SENT");
    assert.equal(current().externalId, "env-half");
  });

  it("erro de validação antes do provedor também devolve a rascunho, sem tocar no provedor", async () => {
    const { repo, current } = fakeRepo(draft({ signers: [] }));
    let calls = 0;
    const svc = service(repo, async () => {
      calls++;
      return ok;
    });
    await assert.rejects(svc.send("req1"), { code: "VALIDATION_ERROR" });
    assert.equal(calls, 0);
    assert.equal(current().status, "DRAFT");
  });

  it("SENDING recente bloqueia; SENDING velho (envio que morreu) é retomado", async () => {
    const fresh = fakeRepo(draft({ status: "SENDING", updatedAt: new Date() }));
    await assert.rejects(service(fresh.repo, async () => ok).send("req1"), {
      code: "CONFLICT",
    });

    const stale = fakeRepo(
      draft({
        status: "SENDING",
        externalId: "env-dead",
        updatedAt: new Date(Date.now() - SENDING_LOCK_MS - 1000),
      }),
    );
    let seen: string | undefined;
    await service(stale.repo, async (input) => {
      seen = input.existingEnvelopeId;
      return ok;
    }).send("req1");
    assert.equal(seen, "env-dead");
    assert.equal(stale.current().status, "SENT");
  });

  it("não cancela nem exclui enquanto o envio está em andamento", async () => {
    const { repo } = fakeRepo(draft({ status: "SENDING" }));
    const svc = service(repo, async () => ok);
    await assert.rejects(svc.cancel("req1"), { code: "CONFLICT" });
    await assert.rejects(svc.remove("req1"), { code: "CONFLICT" });
  });

  it("pedido já enviado não é reenviado", async () => {
    const { repo } = fakeRepo(draft({ status: "SENT", externalId: "env1" }));
    await assert.rejects(service(repo, async () => ok).send("req1"), {
      code: "CONFLICT",
    });
  });
});
