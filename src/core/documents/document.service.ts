import { NotFoundError, ValidationError } from "../shared/errors";
import type { EventBus } from "../ports/event-bus.port";
import type { FileStorage } from "../ports/storage.port";
import type { FileEncryptor } from "../ports/file-encryptor.port";
import type { PdfGenerator } from "../ports/pdf-generator.port";
import type { AudioTranscoder } from "../ports/audio-transcoder.port";
import type { VehicleRepository } from "../vehicles/vehicle.repository";
import type { DocumentCategoryRepository } from "../document-categories/document-category.repository";
import {
  MAX_DOCUMENT_BYTES,
  isAllowedDocumentType,
  isAudioFile,
  isMp3,
  sanitizeFilename,
  type Document,
  type DocumentOwnerType,
} from "./document.entity";
import type {
  CreateDocumentData,
  DocumentRepository,
} from "./document.repository";

export interface AttachDocumentInput {
  ownerType: DocumentOwnerType;
  ownerId: string;
  categoryId?: string | null;
  filename: string;
  contentType: string;
  body: Buffer;
  /** Set when a customer uploads from the portal (enables self-manage). */
  uploadedByCustomerId?: string | null;
}

export interface UpdateDocumentInput {
  /** New category (undefined = keep current). */
  categoryId?: string | null;
  /** New display name (undefined = keep current). Extension follows the bytes. */
  filename?: string;
  /** New file to replace the current one (undefined = keep current bytes). */
  file?: { filename: string; contentType: string; body: Buffer };
}

/**
 * Document use cases. Attaching is polymorphic: any owner (vehicle, customer,
 * rental) uses the same flow. Storage, PDF rendering and persistence are ports.
 */
// Owner types whose file BYTES are encrypted at rest (contêm segredos: certs,
// keys, senhas.txt). O read decifra sempre (passthrough p/ o resto), então dá p/
// ampliar esta lista sem migração.
const ENCRYPTED_FILE_OWNERS: readonly DocumentOwnerType[] = ["COMPANY"];

export class DocumentService {
  constructor(
    private readonly documents: DocumentRepository,
    private readonly categories: DocumentCategoryRepository,
    private readonly vehicles: VehicleRepository,
    private readonly storage: FileStorage,
    private readonly pdf: PdfGenerator,
    private readonly events: EventBus,
    private readonly encryptor: FileEncryptor,
    /** Converts audio to MP3 so it plays everywhere (absent = keep as sent). */
    private readonly audio?: AudioTranscoder,
  ) {}

  private encryptFor(ownerType: DocumentOwnerType, body: Buffer): Buffer {
    return ENCRYPTED_FILE_OWNERS.includes(ownerType)
      ? this.encryptor.encryptBytes(body)
      : body;
  }

  /**
   * An audio file becomes MP3 (a WhatsApp .ogg doesn't play on Safari/iPhone).
   * Without the converter, or if it fails, the file stays as it came.
   */
  private async playable<T extends { filename: string; contentType: string; body: Buffer }>(
    file: T,
  ): Promise<T> {
    if (!this.audio || !isAudioFile(file.contentType, file.filename)) return file;
    if (isMp3(file.contentType, file.filename)) {
      return { ...file, contentType: "audio/mpeg" };
    }
    const mp3 = await this.audio.toMp3(file).catch(() => null);
    if (!mp3) return file;
    const base = file.filename.replace(/\.[^.]+$/, "") || "audio";
    return { ...file, filename: `${base}.mp3`, contentType: "audio/mpeg", body: mp3 };
  }

  async attach(original: AttachDocumentInput): Promise<Document> {
    const data = await this.storeFile(original);
    try {
      return await this.documents.create(data);
    } catch (error) {
      // The row never landed: don't leave the uploaded bytes orphaned.
      await this.discardStoredFiles([data.storageKey]);
      throw error;
    }
  }

  /**
   * Validates and uploads the file WITHOUT creating the Document row — for
   * callers that persist the row inside their own database transaction (see
   * `InspectionService.create`). The caller owns the compensation: if its
   * transaction fails, it must call `discardStoredFiles` with these keys.
   */
  async storeFile(original: AttachDocumentInput): Promise<CreateDocumentData> {
    if (!isAllowedDocumentType(original.contentType, original.filename)) {
      throw new ValidationError(
        `Tipo de arquivo não suportado: ${original.contentType}`,
      );
    }
    if (original.body.byteLength > MAX_DOCUMENT_BYTES) {
      throw new ValidationError("O arquivo excede o limite de 15 MB");
    }
    const input = await this.playable(original);
    if (!isAllowedDocumentType(input.contentType, input.filename)) {
      throw new ValidationError(
        `Tipo de arquivo não suportado: ${input.contentType}`,
      );
    }
    if (input.body.byteLength > MAX_DOCUMENT_BYTES) {
      throw new ValidationError("O arquivo excede o limite de 15 MB");
    }

    // Validate the category exists and belongs to this owner type; its slug is
    // used to bucket files by kind: <ownertype>/<ownerId>/<category>/<file>.
    let categorySlug = "outros";
    if (input.categoryId) {
      categorySlug = await this.resolveCategorySlug(
        input.ownerType,
        input.categoryId,
      );
    }

    const stored = await this.storage.put({
      namespace: this.namespaceFor(
        input.ownerType,
        input.ownerId,
        categorySlug,
      ),
      filename: input.filename,
      contentType: input.contentType,
      body: this.encryptFor(input.ownerType, input.body),
    });

    return {
      ownerType: input.ownerType,
      ownerId: input.ownerId,
      categoryId: input.categoryId ?? null,
      filename: input.filename,
      contentType: stored.contentType,
      size: stored.size,
      storageKey: stored.key,
      url: stored.url,
      uploadedByCustomerId: input.uploadedByCustomerId ?? null,
    };
  }

  /**
   * Compensation for `storeFile`: removes uploaded bytes whose Document row
   * was never written. Best-effort per key — one failed delete doesn't stop
   * the others (and never masks the caller's original error).
   */
  async discardStoredFiles(storageKeys: string[]): Promise<void> {
    for (const key of storageKeys) {
      try {
        await this.storage.delete(key);
      } catch (error) {
        console.warn(`[documents] could not discard orphan file ${key}`, error);
      }
    }
  }

  /** Rename, re-categorise and/or replace a document's file (re-homing it). */
  async update(id: string, input: UpdateDocumentInput): Promise<Document> {
    const doc = await this.documents.findById(id);
    if (!doc) throw new NotFoundError("Document", id);

    const categoryChanged =
      input.categoryId !== undefined &&
      (input.categoryId ?? null) !== (doc.category?.id ?? null);

    // Rename: a extensão vem do arquivo que vai ficar guardado (o novo, se
    // houver substituição; senão o atual — os bytes não mudam).
    let renamed: string | undefined;
    if (input.filename !== undefined) {
      renamed = sanitizeFilename(
        input.filename,
        input.file?.filename ?? doc.filename,
      );
      if (!renamed) throw new ValidationError("Informe o nome do arquivo");
    }
    const nameChanged = renamed !== undefined && renamed !== doc.filename;

    // Nothing to do.
    if (!input.file && !categoryChanged && !nameChanged) return doc;

    // Só renomeou: o storageKey é um uuid (o nome não mora nele), então é uma
    // troca de metadado — sem reescrever o objeto no bucket.
    if (!input.file && !categoryChanged) {
      return this.documents.update(id, { filename: renamed });
    }

    // Target category + slug.
    let targetCategoryId = doc.category?.id ?? null;
    let targetSlug = doc.category?.slug ?? "outros";
    if (input.categoryId !== undefined) {
      targetCategoryId = input.categoryId ?? null;
      targetSlug = input.categoryId
        ? await this.resolveCategorySlug(doc.ownerType, input.categoryId)
        : "outros";
    }

    // Bytes + metadata: from the new file, or re-read the existing object.
    let filename = doc.filename;
    let contentType = doc.contentType;
    let body: Buffer;
    if (input.file) {
      if (!isAllowedDocumentType(input.file.contentType, input.file.filename)) {
        throw new ValidationError(
          `Tipo de arquivo não suportado: ${input.file.contentType}`,
        );
      }
      if (input.file.body.byteLength > MAX_DOCUMENT_BYTES) {
        throw new ValidationError("O arquivo excede o limite de 15 MB");
      }
      const file = await this.playable(input.file);
      filename = renamed ?? file.filename;
      contentType = file.contentType;
      body = this.encryptFor(doc.ownerType, file.body);
    } else {
      // Re-homing only (category change): bytes stay as stored (already encrypted
      // for sensitive owners) — don't re-encrypt.
      filename = renamed ?? doc.filename;
      const existing = await this.storage.read(doc.storageKey);
      if (!existing) {
        throw new ValidationError("Arquivo original não encontrado");
      }
      body = existing;
    }

    const stored = await this.storage.put({
      namespace: this.namespaceFor(doc.ownerType, doc.ownerId, targetSlug),
      filename,
      contentType,
      body,
    });
    if (stored.key !== doc.storageKey) {
      await this.storage.delete(doc.storageKey);
    }

    return this.documents.update(id, {
      categoryId: targetCategoryId,
      filename,
      contentType: stored.contentType,
      size: stored.size,
      storageKey: stored.key,
      url: stored.url,
    });
  }

  async delete(id: string): Promise<void> {
    const doc = await this.documents.findById(id);
    if (!doc) throw new NotFoundError("Document", id);
    await this.storage.delete(doc.storageKey);
    await this.documents.delete(id);
  }

  /** Remove TODOS os documentos de um dono (storage + banco) — usado ao apagar
   *  o dono (ex.: lead) para não deixar arquivo órfão. */
  async deleteByOwner(
    ownerType: DocumentOwnerType,
    ownerId: string,
  ): Promise<void> {
    const docs = await this.documents.listByOwner(ownerType, ownerId);
    for (const doc of docs) {
      await this.storage.delete(doc.storageKey);
      await this.documents.delete(doc.id);
    }
  }

  findById(id: string): Promise<Document | null> {
    return this.documents.findById(id);
  }

  byIds(ids: string[]): Promise<Document[]> {
    return ids.length ? this.documents.findByIds(ids) : Promise.resolve([]);
  }

  /** Resolve a document by its storage key (for authorizing the file route). */
  findByStorageKey(storageKey: string): Promise<Document | null> {
    return this.documents.findByStorageKey(storageKey);
  }

  listByOwner(
    ownerType: DocumentOwnerType,
    ownerId: string,
  ): Promise<Document[]> {
    return this.documents.listByOwner(ownerType, ownerId);
  }

  /** All documents across every owner — mirrors the storage bucket contents. */
  /**
   * Anexos de VÁRIOS donos do mesmo tipo numa query só — para listas com N
   * itens (as cobranças de uma locação, por exemplo), em vez de N consultas.
   */
  listByOwnerIds(
    ownerType: DocumentOwnerType,
    ownerIds: string[],
  ): Promise<Document[]> {
    return this.documents.listByOwnerIds(ownerType, ownerIds);
  }

  listAll(): Promise<Document[]> {
    return this.documents.listAll();
  }

  private async resolveCategorySlug(
    ownerType: DocumentOwnerType,
    categoryId: string,
  ): Promise<string> {
    const category = await this.categories.findById(categoryId);
    if (!category || category.ownerType !== ownerType) {
      throw new ValidationError("Categoria de documento inválida");
    }
    return category.slug;
  }

  private namespaceFor(
    ownerType: DocumentOwnerType,
    ownerId: string,
    categorySlug: string,
  ): string {
    return `${ownerType.toLowerCase()}/${ownerId}/${categorySlug}`;
  }

  /** Read a stored file's bytes by storage key (for the file-serving route). */
  async readFile(storageKey: string): Promise<Buffer | null> {
    const bytes = await this.storage.read(storageKey);
    return bytes ? this.encryptor.decryptBytes(bytes) : null;
  }

  /** Render an on-the-fly vehicle datasheet PDF. Not persisted. */
  async generateVehicleDatasheet(vehicleId: string): Promise<Buffer> {
    const vehicle = await this.vehicles.findById(vehicleId);
    if (!vehicle) throw new NotFoundError("Vehicle", vehicleId);

    return this.pdf.vehicleDatasheet({
      plate: vehicle.plate,
      type: vehicle.type.name,
      brand: vehicle.brand.name,
      model: vehicle.model.name,
      year: vehicle.year,
      category: vehicle.category.name,
      color: vehicle.color,
      chassis: vehicle.chassis,
      renavam: vehicle.renavam,
      status: vehicle.status,
    });
  }

  /**
   * The kind follows the signature (owner, 2026-11-15): "Contrato" becomes
   * "Contrato assinado", "Contrato de Locação" becomes "Contrato de Locação
   * Assinado" — any kind that has a "<kind> assinado" for the same owner.
   * Nobody has to fix the type by hand after Clicksign. Only a LABEL: whether
   * a rental has its contract signed comes from Contract.kind/status, never
   * from this slug.
   */
  private async promoteToSignedCategory(doc: Document): Promise<void> {
    const slug = doc.category?.slug;
    if (!slug || slug.endsWith("-assinado")) return;
    const target = (await this.categories.listByOwnerType(doc.ownerType)).find(
      (c) => c.slug === `${slug}-assinado`,
    );
    if (target) await this.documents.update(doc.id, { categoryId: target.id });
  }

  /**
   * Marks a document signed by OUR id — the signature request (the source of
   * truth of the signing flow) calls this when its envelope completes.
   */
  async markSignedById(documentId: string, signedAt: Date): Promise<void> {
    const doc = await this.documents.findById(documentId);
    if (!doc || doc.signedAt) return;

    const signed = await this.documents.markSigned(doc.id, signedAt);
    await this.promoteToSignedCategory(signed);
    this.events.publish({
      type: "document.signed",
      payload: {
        documentId: signed.id,
        rentalId: signed.ownerType === "RENTAL" ? signed.ownerId : null,
      },
    });
  }
}
