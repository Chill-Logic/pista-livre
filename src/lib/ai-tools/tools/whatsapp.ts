import { z } from "zod";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { type AiTool, parse } from "../shared";

const input = z.object({
  grupo: z.string().trim().max(120).optional(),
  autor: z.string().trim().max(60).optional(),
  quantidade: z.coerce.number().int().min(1).max(100).optional(),
});

const when = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

/** The WhatsApp groups of the bot, read by someone of the team who is in them — chat + MCP. */
export const WHATSAPP_TOOLS: AiTool[] = [
  {
    name: "conversa_do_grupo",
    title: "Ler a conversa do grupo do WhatsApp",
    description:
      'Use para "o que o Leo disse nos últimos áudios?", "resume o que falaram no grupo hoje", "o que a Karina mandou no grupo?". Lê as últimas mensagens dos grupos do WhatsApp em que o Livrinho está liberado E a pessoa participa (a ponte confere no próprio WhatsApp): autor, texto e horário; áudios já vêm transcritos, marcados "(áudio)" — a transcrição é automática e pode ter erros. Guardadas por 7 dias. grupo = pedaço do nome (vazio = todos os grupos da pessoa); autor = pedaço do nome de quem falou; quantidade = até 100 (padrão 40). Num resumo, diga de que grupo veio.',
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        grupo: { type: "string", description: "Pedaço do nome do grupo (vazio = todos os grupos da pessoa)" },
        autor: { type: "string", description: "Pedaço do nome de quem falou (ex.: Leo)" },
        quantidade: { type: "integer", description: "Quantas mensagens (até 100; padrão 40)" },
      },
    },
    async run(raw, ctx) {
      const { grupo, autor, quantidade } = parse(input, raw);
      const user = await prisma.user.findUnique({ where: { id: ctx.userId }, select: { phone: true } });
      if (!user?.phone) {
        throw new ValidationError(
          "Seu usuário não tem telefone cadastrado (Configurações › Usuários): sem ele não dá para saber em que grupos você está.",
        );
      }
      const { groups, read } = await container.whatsapp.conversation(user.phone, {
        group: grupo,
        author: autor,
        limit: quantidade ?? 40,
      });
      if (groups.length === 0) {
        return { grupos: [], aviso: "Você não está em nenhum grupo em que o Livrinho esteja liberado." };
      }
      if (read.length === 0) {
        return { aviso: `Nenhum dos seus grupos tem "${grupo}" no nome.`, seus_grupos: groups.map((g) => g.subject) };
      }
      return {
        grupos: read.map((g) => ({
          grupo: g.subject,
          mensagens: g.messages.map((m) => ({ de: m.author, quando: when.format(new Date(m.sentAt)), texto: m.text })),
        })),
      };
    },
  },
];
