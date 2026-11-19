import { z } from "zod";
import { NOTE_BODY_MAX, NOTE_TITLE_MAX, type NoteOwnerRef } from "@/core/notes/note.entity";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { type AiTool, parse } from "../shared";

const CONFIRM_NOTE =
  "Não grava na hora: devolve uma prévia, e a nota só é salva depois que a pessoa confirmar.";

const ownerInput = {
  locacao: z.string().trim().max(60).optional(),
  cliente_id: z.string().trim().max(60).optional(),
};
const readInput = z.object(ownerInput);
const writeInput = z.object({
  ...ownerInput,
  titulo: z.string().trim().max(NOTE_TITLE_MAX).optional(),
  texto: z.string().trim().max(NOTE_BODY_MAX).optional(),
  anexo_ids: z.array(z.string().trim().min(1).max(60)).max(10).optional(),
});

const OWNER_PROPS = {
  locacao: { type: "string", description: "Código (LOC-…) ou id da locação" },
  cliente_id: { type: "string", description: "Id do cliente (de buscar_clientes)" },
};

/** The record (exactly one: a rental or a customer) and how to call it. */
async function resolveOwner(input: { locacao?: string; cliente_id?: string }) {
  if (!!input.locacao === !!input.cliente_id) {
    throw new ValidationError("Informe a locação OU o cliente_id (um dos dois).");
  }
  if (input.locacao) {
    const rental = await prisma.rental.findFirst({
      where: { OR: [{ id: input.locacao }, { code: input.locacao.toUpperCase() }] },
      select: { id: true, code: true, customer: { select: { name: true } } },
    });
    if (!rental) throw new ValidationError("Locação não encontrada.");
    return {
      ref: { type: "RENTAL", id: rental.id } as NoteOwnerRef,
      label: `Locação ${rental.code} (${rental.customer.name})`,
    };
  }
  const customer = await prisma.customer.findUnique({
    where: { id: input.cliente_id },
    select: { id: true, name: true },
  });
  if (!customer) throw new ValidationError("Cliente não encontrado (use o id de buscar_clientes).");
  return { ref: { type: "CUSTOMER", id: customer.id } as NoteOwnerRef, label: `Cliente ${customer.name}` };
}

/** Files sent to the AI chat that are still unfiled. */
async function checkFiles(ids: string[] | undefined) {
  if (!ids?.length) return [];
  const docs = await prisma.document.findMany({ where: { id: { in: ids } } });
  return ids.map((id) => {
    const doc = docs.find((d) => d.id === id);
    if (!doc) throw new ValidationError(`Anexo ${id} não encontrado: use o anexo_id que veio com o arquivo.`);
    if (doc.ownerType !== "AI_ATTACHMENT") {
      throw new ValidationError(`O anexo "${doc.filename}" já foi guardado em outro cadastro.`);
    }
    return { id: doc.id, filename: doc.filename };
  });
}

/** Notes (staff only) — chat + MCP. */
export const NOTE_TOOLS: AiTool[] = [
  {
    name: "notas",
    title: "Ler notas da equipe",
    description:
      "Use para \"o que anotaram sobre o Fulano?\", \"tem alguma nota na locação LOC-…?\". Notas internas da equipe (o cliente não vê): título, texto, quem escreveu, quando e os arquivos (nomes). Informe a locacao OU o cliente_id; do cliente vêm também as notas de cada locação dele (campo origem diz de onde veio). Mais recentes primeiro, até 30.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: { type: "object", properties: OWNER_PROPS },
    async run(input) {
      const owner = await resolveOwner(parse(readInput, input));
      const related =
        owner.ref.type === "CUSTOMER"
          ? (
              await prisma.rental.findMany({
                where: { customerId: owner.ref.id },
                select: { id: true },
              })
            ).map((r) => ({ type: "RENTAL", id: r.id }) as NoteOwnerRef)
          : [];
      const notes = (await container.notes.list(owner.ref.type, owner.ref.id, related)).slice(0, 30);
      const [files, rentals] = await Promise.all([
        container.documents.listByOwnerIds(
          "NOTE",
          notes.map((n) => n.id),
        ),
        prisma.rental.findMany({
          where: { id: { in: notes.filter((n) => n.ownerType === "RENTAL").map((n) => n.ownerId) } },
          select: { id: true, code: true },
        }),
      ]);
      return {
        de: owner.label,
        notas: notes.map((n) => ({
          titulo: n.title,
          texto: n.body,
          autor: n.authorName,
          em: n.createdAt.toISOString(),
          editada: n.editedAt != null,
          origem:
            n.ownerType === "RENTAL"
              ? `Locação ${rentals.find((r) => r.id === n.ownerId)?.code ?? ""}`.trim()
              : "Cliente",
          arquivos: files.filter((f) => f.ownerId === n.id).map((f) => f.filename),
        })),
      };
    },
  },
];

export const NOTE_WRITE_TOOLS: AiTool[] = [
  {
    name: "anotar",
    title: "Escrever nota da equipe",
    description: `Salva uma nota interna (o cliente não vê) numa locação OU num cliente: título opcional, texto e, se a pessoa mandou arquivos no chat (print, áudio, PDF), os anexo_ids deles. Precisa de título, texto ou arquivo. Use para guardar combinados, ocorrências e conversas ("o cliente avisou que vai atrasar"). ${CONFIRM_NOTE}`,
    kind: "write",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        ...OWNER_PROPS,
        titulo: { type: "string", description: "Título curto (opcional)" },
        texto: { type: "string", description: "O conteúdo da nota" },
        anexo_ids: {
          type: "array",
          items: { type: "string" },
          description: "anexo_id dos arquivos enviados no chat (listar_anexos_enviados)",
        },
      },
    },
    async prepare(input) {
      const data = parse(writeInput, input);
      const owner = await resolveOwner(data);
      const files = await checkFiles(data.anexo_ids);
      if (!data.titulo && !data.texto && !files.length) {
        throw new ValidationError("Escreva algo ou anexe um arquivo.");
      }
      return {
        summary: `Salvar uma nota em ${owner.label}`,
        details: {
          Onde: owner.label,
          ...(data.titulo ? { Título: data.titulo } : {}),
          ...(data.texto ? { Texto: data.texto } : {}),
          ...(files.length ? { Arquivos: files.map((f) => f.filename).join(", ") } : {}),
        },
        payload: data,
      };
    },
    async execute(payload, ctx) {
      const data = parse(writeInput, payload);
      const owner = await resolveOwner(data);
      const files = await checkFiles(data.anexo_ids);
      const user = await prisma.user.findUnique({
        where: { id: ctx.userId },
        select: { id: true, name: true, role: true },
      });
      if (!user) throw new ValidationError("Usuário não encontrado.");
      const note = await container.notes.create(
        user,
        owner.ref.type,
        owner.ref.id,
        { title: data.titulo ?? null, body: data.texto ?? "" },
        [],
        files.length,
      );
      for (const file of files) {
        await prisma.document.updateMany({
          where: { id: file.id, ownerType: "AI_ATTACHMENT" },
          data: { ownerType: "NOTE", ownerId: note.id, categoryId: null },
        });
      }
      return { nota_id: note.id, onde: owner.label, arquivos: files.length };
    },
  },
];
