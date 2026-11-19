import type { Note, NoteOwnerRef, NoteOwnerType } from "./note.entity";

export interface CreateNoteData {
  ownerType: NoteOwnerType;
  ownerId: string;
  title: string | null;
  body: string;
  authorUserId: string;
  authorName: string;
}

export interface NoteRepository {
  /** Newest first. */
  listByOwner(ownerType: NoteOwnerType, ownerId: string): Promise<Note[]>;
  /** Notes of any of these records, newest first. */
  listByOwners(owners: NoteOwnerRef[]): Promise<Note[]>;
  findById(id: string): Promise<Note | null>;
  byIds(ids: string[]): Promise<Note[]>;
  create(data: CreateNoteData): Promise<Note>;
  update(id: string, data: { title: string | null; body: string }): Promise<Note>;
  delete(id: string): Promise<void>;
}
