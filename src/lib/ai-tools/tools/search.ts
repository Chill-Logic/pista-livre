import { z } from "zod";
import { SEARCH_ENTITY_TYPES, type SearchEntityType } from "@/core/search/search-entry";
import { container } from "@/infra/container";
import { type AiTool, parse } from "../shared";

const input = z.object({
  busca: z.string().trim().min(1, "Diga o que procurar").max(120),
  tipos: z.array(z.enum(SEARCH_ENTITY_TYPES)).max(SEARCH_ENTITY_TYPES.length).optional(),
});

/**
 * The same universal search as the Ctrl+K (no AI inside): the assistant uses
 * it when it doesn't know where something is — a plate, a code, a value, a
 * day, a name half remembered. Then it opens the detail with the `ver_*` tool.
 */
export const SEARCH_TOOLS: AiTool[] = [
  {
    name: "buscar_tudo",
    title: "Buscar em tudo (Ctrl+K)",
    description:
      "Busca universal do sistema, a mesma do Ctrl+K: acha locações, cobranças, clientes, veículos, manutenções, débitos, pix recebidos, leads, propostas, documentos (inclusive o texto de recibos/NF em PDF), vistorias, dívidas, contas do mês, custos fixos e parceiros. Entende placa (TUJ4I72), código LOC-, CPF completo, telefone, e-mail, valor (\"130,16\" ou \"R$ 450\"), data (\"22/07\") e id de pix (E2E), e tolera erro de digitação em nomes. Use quando não souber em qual área está o que a pessoa pediu ou para achar pelo valor/data; depois abra o registro com a ferramenta `ver_*` do tipo (o `id` volta em cada item). `tipos` restringe (ex.: [\"payment\"]).",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        busca: { type: "string", description: "O que procurar: nome, placa, código, valor, data, telefone…" },
        tipos: {
          type: "array",
          items: { type: "string", enum: [...SEARCH_ENTITY_TYPES] },
          description: "Só estes tipos (rental, payment, customer, vehicle, maintenance, customerDebt, receipt, lead, proposal, document, inspection, debt, expense, supplier, partner)",
        },
      },
      required: ["busca"],
    },
    async run(raw) {
      const { busca, tipos } = parse(input, raw);
      const result = await container.search.search({
        q: busca,
        types: tipos as SearchEntityType[] | undefined,
        perGroup: tipos?.length ? 15 : 6,
      });
      return {
        reconhecido_como: result.patterns,
        grupos: result.groups.map((g) => ({
          grupo: g.label,
          total: g.total,
          itens: g.items.map((i) => ({
            tipo: i.type,
            id: i.id,
            titulo: i.title,
            resumo: i.subtitle,
            trecho: i.snippet,
            detalhes: Object.fromEntries(i.details.map((d) => [d.label, d.value])),
            abre_em: i.target,
          })),
        })),
        manual: result.guide.map((s) => ({ secao: s.id, titulo: s.title })),
        observacao:
          result.groups.length === 0
            ? "Nada encontrado. Tente outra grafia, só o sobrenome, a placa ou o valor."
            : undefined,
      };
    },
  },
];
