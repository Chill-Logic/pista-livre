import { NextResponse } from "next/server";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { filesOf, readForm } from "../me/me-write";
import {
  RELATED_NOTE_OWNERS,
  assertNoteOwnerExists,
  notesDto,
  parseNoteOwnerType,
} from "./note-dto";

export const OPTIONS = preflight;

/**
 * GET /api/v1/notes?ownerType=RENTAL|CUSTOMER&ownerId=&related=0|1 → { items }
 * newest first. Staff only (the customer never sees notes). With `related`
 * (default 1) the related records' notes come too: on a CUSTOMER, the notes of
 * each of his rentals. Each item: { id, ownerType, ownerId, origin{type,id,
 * label}, title, body, author{id,name}, editedAt, createdAt, canEdit,
 * documents[] }.
 */
export const GET = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  const url = new URL(req.url);
  const ownerType = parseNoteOwnerType(url.searchParams.get("ownerType"));
  const ownerId = url.searchParams.get("ownerId") ?? "";
  if (!ownerId) throw new ValidationError("Dados inválidos", { ownerId: "Informe o registro" });
  const related =
    url.searchParams.get("related") === "0"
      ? []
      : await RELATED_NOTE_OWNERS[ownerType](ownerId);
  const notes = await container.notes.list(ownerType, ownerId, related);
  return NextResponse.json({ items: await notesDto(notes, staff) });
});

/**
 * POST /api/v1/notes (multipart: ownerType, ownerId, title?, body?, files[]
 * repeatable) → 201 + the note. Needs a title, a text or a file. One request:
 * if a file fails, nothing is kept. More files later: POST /documents with
 * ownerType=NOTE.
 */
export const POST = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  const form = await readForm(req);
  const ownerType = parseNoteOwnerType(form.get("ownerType"));
  const ownerId = String(form.get("ownerId") ?? "");
  await assertNoteOwnerExists(ownerType, ownerId);
  const files = await Promise.all(
    filesOf(form, "files").map(async (file) => ({
      filename: file.name,
      contentType: file.type,
      body: Buffer.from(await file.arrayBuffer()),
    })),
  );
  const note = await container.notes.create(
    staff,
    ownerType,
    ownerId,
    { title: String(form.get("title") ?? ""), body: String(form.get("body") ?? "") },
    files,
  );
  const [dto] = await notesDto([note], staff);
  return NextResponse.json(dto, { status: 201 });
});
