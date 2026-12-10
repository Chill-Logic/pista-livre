import type { Prisma, PrismaClient } from "@prisma/client";
import { fieldCipher } from "@/infra/crypto/field-cipher";
import type { DocumentOwnerType } from "@/core/documents/document.entity";
import { LIVE_SIGNATURE_STATUSES } from "@/core/signatures/signature-request.entity";
import type {
  SignatureRequest,
  SignatureRequestSigner,
  SignatureRequestSource,
  SignatureRequestStatus,
  SignatureSignerStatus,
  SignerChannel,
  SignerInput,
  SignerRole,
} from "@/core/signatures/signature-request.entity";
import type {
  CreateSignatureRequestData,
  ListSignatureRequestsFilter,
  SignatureRequestRepository,
  UpdateSignatureRequestData,
} from "@/core/signatures/signature-request.repository";

const withSigners = {
  signers: { orderBy: [{ order: "asc" }, { createdAt: "asc" }] },
} satisfies Prisma.SignatureRequestInclude;

type Row = Prisma.SignatureRequestGetPayload<{ include: typeof withSigners }>;
type SignerRow = Row["signers"][number];

function toSigner(row: SignerRow): SignatureRequestSigner {
  return {
    id: row.id,
    requestId: row.requestId,
    name: row.name,
    // CPF cifrado em repouso — decifra na saída (passthrough p/ legado).
    documentation: fieldCipher.decrypt(row.documentation),
    email: row.email,
    phone: row.phone,
    order: row.order,
    role: row.role as SignerRole,
    notify: row.notify as SignerChannel,
    status: row.status as SignatureSignerStatus,
    customerId: row.customerId,
    userId: row.userId,
    externalId: row.externalId,
    signedAt: row.signedAt,
    createdAt: row.createdAt,
  };
}

function toEntity(row: Row): SignatureRequest {
  return {
    id: row.id,
    documentId: row.documentId,
    attachedDocumentIds: row.attachedDocumentIds ?? [],
    name: row.name,
    status: row.status as SignatureRequestStatus,
    source: row.source as SignatureRequestSource,
    message: row.message,
    deadlineAt: row.deadlineAt,
    remindInterval: row.remindInterval,
    autoClose: row.autoClose,
    provider: row.provider,
    externalId: row.externalId,
    externalDocumentId: row.externalDocumentId,
    sentAt: row.sentAt,
    signedAt: row.signedAt,
    createdByUserId: row.createdByUserId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    signers: row.signers.map(toSigner),
  };
}

function signerData(signer: SignerInput) {
  return {
    name: signer.name,
    documentation: fieldCipher.encrypt(signer.documentation ?? null),
    email: signer.email,
    phone: signer.phone ?? null,
    order: signer.order,
    role: signer.role,
    notify: signer.notify,
    customerId: signer.customerId ?? null,
    userId: signer.userId ?? null,
    externalId: signer.externalId ?? null,
  };
}

export class PrismaSignatureRequestRepository
  implements SignatureRequestRepository
{
  constructor(private readonly db: PrismaClient) {}

  async create(data: CreateSignatureRequestData): Promise<SignatureRequest> {
    const company = await this.db.company.findFirst({ select: { id: true } });
    const row = await this.db.signatureRequest.create({
      data: { ...data, companyId: company?.id ?? null },
      include: withSigners,
    });
    return toEntity(row);
  }

  async findById(id: string): Promise<SignatureRequest | null> {
    const row = await this.db.signatureRequest.findUnique({
      where: { id },
      include: withSigners,
    });
    return row ? toEntity(row) : null;
  }

  async findByExternalId(externalId: string): Promise<SignatureRequest | null> {
    const row = await this.db.signatureRequest.findFirst({
      where: { externalId },
      include: withSigners,
    });
    return row ? toEntity(row) : null;
  }

  async findByExternalDocumentId(
    externalDocumentId: string,
  ): Promise<SignatureRequest | null> {
    const row = await this.db.signatureRequest.findFirst({
      where: { externalDocumentId },
      include: withSigners,
    });
    return row ? toEntity(row) : null;
  }

  async findLiveByDocumentId(
    documentId: string,
  ): Promise<SignatureRequest | null> {
    const row = await this.db.signatureRequest.findFirst({
      where: {
        OR: [{ documentId }, { attachedDocumentIds: { has: documentId } }],
        status: { in: [...LIVE_SIGNATURE_STATUSES] },
      },
      include: withSigners,
    });
    return row ? toEntity(row) : null;
  }

  async findByDocumentIds(documentIds: string[]): Promise<SignatureRequest[]> {
    if (!documentIds.length) return [];
    const rows = await this.db.signatureRequest.findMany({
      where: { OR: [{ documentId: { in: documentIds } }, { attachedDocumentIds: { hasSome: documentIds } }] },
      include: withSigners,
      orderBy: { createdAt: "desc" },
    });
    return rows.map(toEntity);
  }

  async list(filter: ListSignatureRequestsFilter): Promise<SignatureRequest[]> {
    const rows = await this.db.signatureRequest.findMany({
      where: filter.status?.length ? { status: { in: filter.status } } : {},
      include: withSigners,
      orderBy: { createdAt: "desc" },
    });
    return rows.map(toEntity);
  }

  async listByOwner(
    ownerType: DocumentOwnerType,
    ownerId: string,
  ): Promise<SignatureRequest[]> {
    // O dono é do DOCUMENTO; o pedido chega por ele. Sem @relation no schema
    // (mesma razão das FKs cruas da Fatia 3), então resolvemos em dois passos.
    const docs = await this.db.document.findMany({
      where: { ownerType, ownerId },
      select: { id: true },
    });
    return this.findByDocumentIds(docs.map((d) => d.id));
  }

  async update(
    id: string,
    data: UpdateSignatureRequestData,
  ): Promise<SignatureRequest> {
    const row = await this.db.signatureRequest.update({
      where: { id },
      data,
      include: withSigners,
    });
    return toEntity(row);
  }

  async replaceSigners(
    id: string,
    signers: SignerInput[],
  ): Promise<SignatureRequest> {
    // Troca atômica: a tela manda a lista inteira, então apagar+recriar é mais
    // simples (e mais seguro) do que diffar por id.
    const row = await this.db.$transaction(async (tx) => {
      await tx.signatureRequestSigner.deleteMany({ where: { requestId: id } });
      if (signers.length) {
        await tx.signatureRequestSigner.createMany({
          data: signers.map((signer) => ({ ...signerData(signer), requestId: id })),
        });
      }
      return tx.signatureRequest.findUniqueOrThrow({
        where: { id },
        include: withSigners,
      });
    });
    return toEntity(row);
  }

  async setReviewed(id: string, userId: string, at: Date): Promise<void> {
    await this.db.signatureRequest.update({ where: { id }, data: { reviewedByUserId: userId, reviewedAt: at } });
  }

  async setSentBy(id: string, userId: string): Promise<void> {
    await this.db.signatureRequest.update({ where: { id }, data: { sentByUserId: userId } });
  }

  async claimForSending(
    id: string,
    staleBefore: Date,
  ): Promise<SignatureRequest | null> {
    // One UPDATE … WHERE status = DRAFT: the database decides who wins a
    // double click, never a read-then-write in the service.
    const { count } = await this.db.signatureRequest.updateMany({
      where: {
        id,
        OR: [
          { status: "DRAFT" },
          { status: "SENDING", updatedAt: { lt: staleBefore } },
        ],
      },
      data: { status: "SENDING" },
    });
    return count ? this.findById(id) : null;
  }

  async releaseToDraft(id: string): Promise<SignatureRequest> {
    await this.db.signatureRequest.updateMany({
      where: { id, status: "SENDING" },
      data: { status: "DRAFT" },
    });
    const row = await this.db.signatureRequest.findUniqueOrThrow({
      where: { id },
      include: withSigners,
    });
    return toEntity(row);
  }

  async setEnvelope(
    id: string,
    provider: string,
    externalId: string,
  ): Promise<void> {
    await this.db.signatureRequest.update({
      where: { id },
      data: { provider, externalId },
    });
  }

  async markSent(
    id: string,
    data: {
      provider: string;
      externalId: string;
      externalDocumentId: string | null;
      signerExternalIds: (string | null)[];
    },
  ): Promise<SignatureRequest> {
    const row = await this.db.$transaction(async (tx) => {
      const current = await tx.signatureRequest.findUniqueOrThrow({
        where: { id },
        include: withSigners,
      });
      await Promise.all(
        current.signers.map((signer, index) =>
          data.signerExternalIds[index]
            ? tx.signatureRequestSigner.update({
                where: { id: signer.id },
                data: { externalId: data.signerExternalIds[index] },
              })
            : Promise.resolve(),
        ),
      );
      return tx.signatureRequest.update({
        where: { id },
        data: {
          provider: data.provider,
          externalId: data.externalId,
          externalDocumentId: data.externalDocumentId,
          status: "SENT",
          sentAt: new Date(),
        },
        include: withSigners,
      });
    });
    return toEntity(row);
  }

  async setStatus(
    id: string,
    status: SignatureRequestStatus,
    signedAt?: Date | null,
  ): Promise<SignatureRequest> {
    const row = await this.db.signatureRequest.update({
      where: { id },
      data: { status, ...(signedAt !== undefined ? { signedAt } : {}) },
      include: withSigners,
    });
    return toEntity(row);
  }

  async setSignerStatus(
    signerId: string,
    status: SignatureSignerStatus,
    signedAt: Date | null,
  ): Promise<void> {
    await this.db.signatureRequestSigner.update({
      where: { id: signerId },
      data: { status, signedAt },
    });
  }

  async delete(id: string): Promise<void> {
    await this.db.signatureRequest.delete({ where: { id } });
  }
}
