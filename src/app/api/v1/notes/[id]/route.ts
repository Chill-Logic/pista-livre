import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { notesDto } from "../note-dto";

export const OPTIONS = preflight;

/** GET /api/v1/notes/:id → the note (same item as the list), 404 if gone. Staff only. */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  const { id } = await params;
  const [dto] = await notesDto([await container.notes.get(id)], staff);
  return NextResponse.json(dto);
});

/** PUT /api/v1/notes/:id { title?, body? } → the note. Author or admin (else 403). */
export const PUT = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  const { id } = await params;
  const body = await readJsonBody(req);
  const note = await container.notes.update(staff, id, {
    title: typeof body.title === "string" ? body.title : null,
    body: typeof body.body === "string" ? body.body : "",
  });
  const [dto] = await notesDto([note], staff);
  return NextResponse.json(dto);
});

/** DELETE /api/v1/notes/:id → 204 (+ its files). Author or admin (else 403). */
export const DELETE = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  const { id } = await params;
  await container.notes.delete(staff, id);
  return new Response(null, { status: 204 });
});
