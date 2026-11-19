import type { Note, NoteOwnerRef, NoteOwnerType } from "@/core/notes/note.entity";
import { NOTE_OWNER_TYPES } from "@/core/notes/note.entity";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { toDocumentDto } from "@/app/api/v1/document-dto";

export function parseNoteOwnerType(value: unknown): NoteOwnerType {
  const v = String(value ?? "");
  if (!(NOTE_OWNER_TYPES as readonly string[]).includes(v)) {
    throw new ValidationError("Dados inválidos", { ownerType: "Tipo de dono inválido" });
  }
  return v as NoteOwnerType;
}

// Exhaustive: a new owner type doesn't compile until it says where its row lives.
const OWNER_EXISTS: Record<NoteOwnerType, (id: string) => Promise<unknown>> = {
  RENTAL: (id) => prisma.rental.findUnique({ where: { id }, select: { id: true } }),
  CUSTOMER: (id) => prisma.customer.findUnique({ where: { id }, select: { id: true } }),
};

export async function assertNoteOwnerExists(ownerType: NoteOwnerType, ownerId: string) {
  if (!ownerId || !(await OWNER_EXISTS[ownerType](ownerId))) {
    throw new ValidationError("Dados inválidos", { ownerId: "Registro não encontrado" });
  }
}

/**
 * The records whose notes also show on this one (the "intermediate" relations):
 * a customer sees the notes of each of his rentals. Exhaustive, like above.
 */
export const RELATED_NOTE_OWNERS: Record<
  NoteOwnerType,
  (id: string) => Promise<NoteOwnerRef[]>
> = {
  RENTAL: async () => [],
  CUSTOMER: async (id) =>
    (
      await prisma.rental.findMany({ where: { customerId: id }, select: { id: true } })
    ).map((r) => ({ type: "RENTAL", id: r.id })),
};

/** Where each note hangs, in words ("Cliente", "Locação LOC-…"). */
async function originLabels(notes: Note[]): Promise<Map<string, string>> {
  const ids = (type: NoteOwnerType) => [
    ...new Set(notes.filter((n) => n.ownerType === type).map((n) => n.ownerId)),
  ];
  const [rentals, customers] = await Promise.all([
    ids("RENTAL").length
      ? prisma.rental.findMany({ where: { id: { in: ids("RENTAL") } }, select: { id: true, code: true } })
      : [],
    ids("CUSTOMER").length
      ? prisma.customer.findMany({ where: { id: { in: ids("CUSTOMER") } }, select: { id: true, name: true } })
      : [],
  ]);
  return new Map<string, string>([
    ...rentals.map((r) => [`RENTAL:${r.id}`, `Locação ${r.code}`] as const),
    ...customers.map((c) => [`CUSTOMER:${c.id}`, `Cliente ${c.name}`] as const),
  ]);
}

/**
 * Notes with their files; `canEdit` = the viewer wrote it or is an admin;
 * `origin` = the record it hangs on (differs from the page when it came from
 * a related record, e.g. a rental's note on the customer page).
 */
export async function notesDto(notes: Note[], viewer: { id: string; role: string }) {
  const [docs, labels] = await Promise.all([
    container.documents.listByOwnerIds(
      "NOTE",
      notes.map((n) => n.id),
    ),
    originLabels(notes),
  ]);
  return notes.map((n) => ({
    id: n.id,
    ownerType: n.ownerType,
    ownerId: n.ownerId,
    origin: {
      type: n.ownerType,
      id: n.ownerId,
      label: labels.get(`${n.ownerType}:${n.ownerId}`) ?? null,
    },
    title: n.title,
    body: n.body,
    author: { id: n.authorUserId, name: n.authorName },
    editedAt: n.editedAt,
    createdAt: n.createdAt,
    canEdit: n.authorUserId === viewer.id || viewer.role === "ADMIN",
    documents: docs.filter((d) => d.ownerId === n.id).map(toDocumentDto),
  }));
}
