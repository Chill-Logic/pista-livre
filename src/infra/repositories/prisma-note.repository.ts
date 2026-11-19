import type { Note as NoteRow, PrismaClient } from "@prisma/client";
import type { Note, NoteOwnerRef, NoteOwnerType } from "@/core/notes/note.entity";
import type { CreateNoteData, NoteRepository } from "@/core/notes/note.repository";

function toNote(r: NoteRow): Note {
  return {
    id: r.id,
    ownerType: r.ownerType as NoteOwnerType,
    ownerId: r.ownerId,
    title: r.title,
    body: r.body,
    authorUserId: r.authorUserId,
    authorName: r.authorName,
    editedAt: r.editedAt,
    createdAt: r.createdAt,
  };
}

export class PrismaNoteRepository implements NoteRepository {
  constructor(private readonly db: PrismaClient) {}

  async listByOwner(ownerType: NoteOwnerType, ownerId: string): Promise<Note[]> {
    const rows = await this.db.note.findMany({
      where: { ownerType, ownerId },
      orderBy: { createdAt: "desc" },
    });
    return rows.map(toNote);
  }

  async listByOwners(owners: NoteOwnerRef[]): Promise<Note[]> {
    if (!owners.length) return [];
    const rows = await this.db.note.findMany({
      where: { OR: owners.map((o) => ({ ownerType: o.type, ownerId: o.id })) },
      orderBy: { createdAt: "desc" },
    });
    return rows.map(toNote);
  }

  async findById(id: string): Promise<Note | null> {
    const row = await this.db.note.findUnique({ where: { id } });
    return row ? toNote(row) : null;
  }

  async byIds(ids: string[]): Promise<Note[]> {
    const rows = await this.db.note.findMany({ where: { id: { in: ids } } });
    return rows.map(toNote);
  }

  async create(data: CreateNoteData): Promise<Note> {
    return toNote(await this.db.note.create({ data }));
  }

  async update(id: string, data: { title: string | null; body: string }): Promise<Note> {
    return toNote(
      await this.db.note.update({ where: { id }, data: { ...data, editedAt: new Date() } }),
    );
  }

  async delete(id: string): Promise<void> {
    await this.db.note.delete({ where: { id } });
  }
}
