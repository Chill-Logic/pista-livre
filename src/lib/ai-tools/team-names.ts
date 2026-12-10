import { canonicalPhone, phonesOf } from "@/core/shared/phone";
import { prisma } from "@/infra/db/prisma";

/**
 * WhatsApp shows whatever name each person chose (an emoji, another alphabet:
 * Jéssica's appears in Japanese to who hasn't saved her number). The system
 * knows the team by phone: phone → the name in Configurações › Usuários.
 * Phones of nobody in the team are simply left out.
 */
export async function teamNamesByPhone(phones: unknown[]): Promise<Map<string, string>> {
  const wanted = [
    ...new Set(phones.filter((p): p is string => typeof p === "string" && p.replace(/\D/g, "").length >= 10)),
  ];
  const out = new Map<string, string>();
  if (wanted.length === 0) return out;
  const keyOf = new Map(wanted.map((p) => [p, canonicalPhone(p)]));
  const keys = [...new Set([...keyOf.values()].filter((k): k is string => !!k))];
  const rows = await prisma.userPhone.findMany({
    where: { phoneKey: { in: keys } },
    select: { phoneKey: true, user: { select: { name: true } } },
  });
  const nameOf = new Map(rows.map((r) => [r.phoneKey, r.user.name]));
  for (const phone of wanted) {
    const name = nameOf.get(keyOf.get(phone) ?? "");
    if (name) out.set(phone, name);
  }
  return out;
}

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

/** Phones (main and extra) of the team members whose registered name contains this ("jessica" → Jessica Souza's). */
export async function teamPhonesByName(name: string | undefined): Promise<string[]> {
  const key = name ? fold(name) : "";
  if (key.length < 3) return [];
  const users = await prisma.user.findMany({ select: { name: true, phone: true, extraPhones: true } });
  return users.filter((u) => fold(u.name).includes(key)).flatMap(phonesOf).slice(0, 10);
}

/** "QUEM É QUEM" for the chat's context: the WhatsApp name → the registered one. */
export function whoIsWhoContext(people: { name: string | null; phone: string }[], names: Map<string, string>): string {
  const lines = people
    .map((p) => {
      const real = names.get(p.phone);
      if (!real) return null;
      return p.name && p.name.trim() && p.name.trim() !== real ? `• "${p.name.trim()}" no WhatsApp = ${real} (equipe)` : null;
    })
    .filter((l): l is string => !!l);
  if (lines.length === 0) return "";
  return [
    "QUEM É QUEM NO HISTÓRICO (pelo telefone, cadastro de Usuários; o nome do WhatsApp pode ser apelido, emoji ou outro alfabeto):",
    ...[...new Set(lines)],
    "Use sempre o nome do cadastro.",
  ].join("\n");
}
