import type { DocumentService } from "../documents/document.service";
import { ForbiddenError, NotFoundError, ValidationError } from "../shared/errors";
import {
  NOTE_BODY_MAX,
  NOTE_TITLE_MAX,
  type Note,
  type NoteOwnerRef,
  type NoteOwnerType,
} from "./note.entity";
import type { NoteRepository } from "./note.repository";

/** Who is acting (staff). */
export interface NoteActor {
  id: string;
  name: string;
  role: string;
}

export interface NoteFile {
  filename: string;
  contentType: string;
  body: Buffer;
}

export interface NoteInput {
  title?: string | null;
  body?: string | null;
}

function clean(input: NoteInput): { title: string | null; body: string } {
  const title = (input.title ?? "").trim() || null;
  const body = (input.body ?? "").replace(/\s+$/, "");
  if (title && title.length > NOTE_TITLE_MAX) {
    throw new ValidationError("Título longo demais", {
      title: `Use até ${NOTE_TITLE_MAX} caracteres`,
    });
  }
  if (body.length > NOTE_BODY_MAX) {
    throw new ValidationError("Nota longa demais", {
      body: `Use até ${NOTE_BODY_MAX.toLocaleString("pt-BR")} caracteres`,
    });
  }
  return { title, body };
}

/**
 * Staff notes on any record (polymorphic). A note needs at least a title, a
 * text or a file; the files are Documents with ownerType NOTE. Only the author
 * or an ADMIN edits/deletes.
 */
export class NoteService {
  constructor(
    private readonly notes: NoteRepository,
    private readonly documents: DocumentService,
  ) {}

  /**
   * The record's notes plus those of the records related to it (a customer's
   * rentals), newest first: who opens the customer sees everything about him.
   */
  list(
    ownerType: NoteOwnerType,
    ownerId: string,
    related: NoteOwnerRef[] = [],
  ): Promise<Note[]> {
    if (!related.length) return this.notes.listByOwner(ownerType, ownerId);
    return this.notes.listByOwners([{ type: ownerType, id: ownerId }, ...related]);
  }

  async get(id: string): Promise<Note> {
    const note = await this.notes.findById(id);
    if (!note) throw new NotFoundError("Note", id);
    return note;
  }

  byIds(ids: string[]): Promise<Note[]> {
    return ids.length ? this.notes.byIds(ids) : Promise.resolve([]);
  }

  async create(
    actor: NoteActor,
    ownerType: NoteOwnerType,
    ownerId: string,
    input: NoteInput,
    files: NoteFile[] = [],
    /** Files already stored elsewhere that will be moved under the note. */
    filesAttachedLater = 0,
  ): Promise<Note> {
    const { title, body } = clean(input);
    if (!title && !body.trim() && files.length === 0 && filesAttachedLater === 0) {
      throw new ValidationError("Escreva algo ou anexe um arquivo", {
        body: "Escreva algo ou anexe um arquivo",
      });
    }
    const note = await this.notes.create({
      ownerType,
      ownerId,
      title,
      body,
      authorUserId: actor.id,
      authorName: actor.name,
    });
    try {
      for (const file of files) {
        await this.documents.attach({ ownerType: "NOTE", ownerId: note.id, ...file });
      }
    } catch (error) {
      // A note missing the file it was written for would mislead: undo it all.
      await this.documents.deleteByOwner("NOTE", note.id).catch(() => undefined);
      await this.notes.delete(note.id).catch(() => undefined);
      throw error;
    }
    return note;
  }

  async update(actor: NoteActor, id: string, input: NoteInput): Promise<Note> {
    const note = await this.mustOwn(actor, id);
    const { title, body } = clean(input);
    if (!title && !body.trim()) {
      const files = await this.documents.listByOwner("NOTE", id);
      if (files.length === 0) {
        throw new ValidationError("Escreva algo ou anexe um arquivo", {
          body: "Escreva algo ou anexe um arquivo",
        });
      }
    }
    if (title === note.title && body === note.body) return note;
    return this.notes.update(id, { title, body });
  }

  async delete(actor: NoteActor, id: string): Promise<void> {
    await this.mustOwn(actor, id);
    await this.documents.deleteByOwner("NOTE", id);
    await this.notes.delete(id);
  }

  /** The owner record is gone: its notes and their files go too. */
  async deleteAllOf(ownerType: NoteOwnerType, ownerId: string): Promise<void> {
    for (const note of await this.notes.listByOwner(ownerType, ownerId)) {
      await this.documents.deleteByOwner("NOTE", note.id);
      await this.notes.delete(note.id);
    }
  }

  /** The author, or an admin; anyone else gets 403. */
  async mustOwn(actor: NoteActor, id: string): Promise<Note> {
    const note = await this.notes.findById(id);
    if (!note) throw new NotFoundError("Note", id);
    if (note.authorUserId !== actor.id && actor.role !== "ADMIN") {
      throw new ForbiddenError("Só quem escreveu a nota (ou um administrador) pode mudá-la");
    }
    return note;
  }
}
