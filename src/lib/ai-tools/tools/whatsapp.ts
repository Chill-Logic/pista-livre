import { z } from "zod";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { type AiTool, parse } from "../shared";
import { teamNamesByPhone, teamPhonesByName } from "../team-names";
import { groupReadScope } from "../whatsapp-surface";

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

/** The reply the chat sends as is (the route honors it), skipping the model's words. */
export const FIXED_REPLY = "resposta_fixa";
const OTHER_GROUP_REPLY = "Aqui no grupo eu só leio este grupo. Para outro grupo, me pergunte no meu privado.";

/** The WhatsApp groups of the bot, read by someone of the team who is in them — chat + MCP. */
export const WHATSAPP_TOOLS: AiTool[] = [
  {
    name: "conversa_do_grupo",
    title: "Ler a conversa do grupo do WhatsApp",
    description:
      'Use para "o que o Leo disse nos últimos áudios?", "resume o que falaram no grupo hoje", "o que a Karina mandou no grupo?". Lê as últimas mensagens dos grupos do WhatsApp em que o Livrinho está liberado E a pessoa participa (a ponte confere no próprio WhatsApp): autor, texto e horário; áudios já vêm transcritos, marcados "(áudio)" — a transcrição é automática e pode ter erros. Guardadas por 7 dias. Dentro de um grupo do WhatsApp, lê SÓ aquele grupo (nunca cite outros grupos ali: todos do grupo leem a resposta); no privado, nas telas e no MCP, os grupos da pessoa. grupo = pedaço do nome (vazio = todos os grupos da pessoa); autor = pedaço do nome de quem falou; quantidade = até 100 (padrão 40).',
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
      const { grupo: asked, autor, quantidade } = parse(input, raw);
      // In a group, the answer is read by everyone there: only THAT group, ever
      // (another group's name or content would leak to people who aren't in it).
      const scope = groupReadScope(ctx, asked);
      if (scope.scope === "denied") {
        return { aviso: "Não sei de que conversa veio este pedido; por segurança, não leio grupos aqui." };
      }
      const here = scope.scope === "here";
      const grupo = scope.group;
      // Who reads the answer decides what may be read: on WhatsApp, the number
      // that wrote (it may be the company mobile, in other groups than the
      // person's own); on the screens, the person's registered phone.
      const user = ctx.actingPhone
        ? { phone: ctx.actingPhone }
        : await prisma.user.findUnique({ where: { id: ctx.userId }, select: { phone: true } });
      if (!user?.phone) {
        throw new ValidationError(
          "Seu usuário não tem telefone cadastrado (Configurações › Usuários): sem ele não dá para saber em que grupos você está.",
        );
      }
      const { groups, read } = await container.whatsapp.conversation(user.phone, {
        group: grupo,
        author: autor,
        // Also by phone: in WhatsApp the person may go by a nickname or another alphabet.
        authorPhones: await teamPhonesByName(autor),
        limit: quantidade ?? 40,
      });
      if (here) {
        // Never a word about the person's other groups here.
        if (read.length === 0) return { aviso: "Não consigo ler este grupo agora." };
      } else {
        if (groups.length === 0) {
          return { grupos: [], aviso: "Você não está em nenhum grupo em que o Livrinho esteja liberado." };
        }
        if (read.length === 0) {
          return { aviso: `Nenhum dos seus grupos tem "${grupo}" no nome.`, seus_grupos: groups.map((g) => g.subject) };
        }
      }
      // Asked for another group from inside a group: a fixed answer (the
      // model didn't follow the instruction alone), never a word about the
      // other group — not even whether it exists.
      const fold = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      const current = read[0]?.subject ?? "";
      if (here && asked?.trim() && asked.trim() !== scope.group && !fold(current).includes(fold(asked.trim()))) {
        return { [FIXED_REPLY]: OTHER_GROUP_REPLY };
      }
      const onlyHere = {};
      // The registered name, not the WhatsApp nickname (emoji, another alphabet).
      const names = await teamNamesByPhone(read.flatMap((g) => g.messages.map((m) => m.authorPhone)));
      return {
        ...onlyHere,
        grupos: read.map((g) => ({
          grupo: g.subject,
          mensagens: g.messages.map((m) => ({
            de: (m.authorPhone && names.get(m.authorPhone)) || m.author,
            quando: when.format(new Date(m.sentAt)),
            texto: m.text,
          })),
        })),
      };
    },
  },
];
