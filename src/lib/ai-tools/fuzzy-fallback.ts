import { closest } from "@/core/shared/fuzzy";
import { prisma } from "@/infra/db/prisma";
import type { AiTool } from "./shared";
import { REAL_CUSTOMER } from "@/infra/db/metrics-scope";

type Candidate = { id: string; rotulo: string; texto: string };

/** What each search can be confused with: the records' names, said the way people say them. */
const LOADERS: Record<string, () => Promise<Candidate[]>> = {
  buscar_clientes: async () =>
    (await prisma.customer.findMany({ where: REAL_CUSTOMER, select: { id: true, name: true } })).map((c) => ({
      id: c.id,
      rotulo: c.name,
      texto: c.name,
    })),
  buscar_locacoes: async () =>
    (
      await prisma.rental.findMany({
        select: { id: true, code: true, customer: { select: { name: true } }, vehicle: { select: { plate: true } } },
      })
    ).map((r) => ({
      id: r.id,
      rotulo: `${r.code} · ${r.customer.name} · ${r.vehicle.plate}`,
      texto: `${r.customer.name} ${r.vehicle.plate} ${r.code}`,
    })),
  buscar_veiculos: async () =>
    (
      await prisma.vehicle.findMany({
        select: { id: true, plate: true, model: { select: { name: true, brand: { select: { name: true } } } } },
      })
    ).map((v) => ({
      id: v.id,
      rotulo: `${v.plate} · ${v.model.brand.name} ${v.model.name}`,
      texto: `${v.plate} ${v.model.brand.name} ${v.model.name}`,
    })),
  buscar_leads: async () =>
    (await prisma.lead.findMany({ select: { id: true, name: true } })).map((l) => ({
      id: l.id,
      rotulo: l.name,
      texto: l.name,
    })),
  buscar_parceiros: async () =>
    (await prisma.partner.findMany({ select: { id: true, name: true, tradeName: true } })).map((p) => ({
      id: p.id,
      rotulo: p.tradeName ? `${p.name} (${p.tradeName})` : p.name,
      texto: [p.name, p.tradeName].filter(Boolean).join(" "),
    })),
};

/** What to answer when a customer said by name isn't there: the closest ones, to offer. */
export async function customerNotFound(said: string) {
  const similar = closest(said, await LOADERS.buscar_clientes(), (c) => c.texto);
  return {
    encontrados: 0,
    parecidos: similar.map((c) => ({ id: c.id, nome: c.rotulo })),
    observacao: similar.length
      ? `Nenhum cliente com "${said}" exatamente. Parecidos: NÃO escolha sozinho, nem com um só parecido — confirme ANTES com oferecer_opcoes (e "Nenhum desses") e consulte de novo com o id escolhido.`
      : `Nenhum cliente parecido com "${said}". Pergunte o nome de outro jeito.`,
  };
}

/**
 * A name said another way found only look-alikes: the answer can't be about
 * a guess. The confirmation to show instead ("Você quis dizer…?"), built from
 * every look-alike the searches of this answer returned — null when none did.
 */
export function confirmationFromReads(reads: { result: unknown }[]) {
  const names = new Set<string>();
  for (const { result } of reads) {
    const similar = (result as { parecidos?: unknown } | null)?.parecidos;
    if (!Array.isArray(similar)) continue;
    for (const item of similar) {
      const name = (item as { nome?: unknown })?.nome;
      if (typeof name === "string" && name) names.add(name);
    }
  }
  if (names.size === 0) return null;
  const options = [...names].slice(0, 5);
  return {
    reply: "Não achei esse nome exatamente.",
    choices: {
      question: options.length === 1 ? `Você quis dizer ${options[0]}?` : "Qual destes você quis dizer?",
      options: options.length === 1 ? [`Sim, ${options[0]}`, "Não, é outra pessoa"] : [...options, "Nenhum desses"],
    },
  };
}

/** Nothing found: an empty list, or the list inside the tool's answer. */
function foundNothing(result: unknown): boolean {
  if (Array.isArray(result)) return result.length === 0;
  if (!result || typeof result !== "object") return false;
  const lists = Object.values(result).filter(Array.isArray);
  return lists.length > 0 && lists.every((list) => list.length === 0);
}

/**
 * A search that found nothing with the exact text answers the closest names
 * instead ("wiliam" → Willamys, William), for the AI to OFFER — never pick.
 */
export function withFuzzyFallback(tool: AiTool): AiTool {
  const load = LOADERS[tool.name];
  if (!load || tool.kind === "write") return tool;
  const run = tool.run.bind(tool);
  return {
    ...tool,
    async run(input, ctx) {
      const result = await run(input, ctx);
      const said = typeof (input as { busca?: unknown })?.busca === "string" ? (input as { busca: string }).busca : "";
      if (!said.trim() || !foundNothing(result)) return result;
      const similar = closest(said, await load(), (c) => c.texto);
      if (similar.length === 0) return result;
      return {
        encontrados: 0,
        parecidos: similar.map((c) => ({ id: c.id, nome: c.rotulo })),
        observacao: `Nada com "${said}" exatamente. Estes são parecidos: NÃO escolha sozinho, nem com um só parecido e nem "achando que é" — confirme ANTES de dizer qualquer dado, com oferecer_opcoes (e "Nenhum desses"), e siga com o id do que a pessoa escolher.`,
      };
    },
  };
}
