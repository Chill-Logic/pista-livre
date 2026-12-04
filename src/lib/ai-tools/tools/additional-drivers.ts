import { z } from "zod";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { additionalDriversView } from "@/lib/additional-drivers-view";
import { type AiTool, parse } from "../shared";

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const money = (n: number) => brl.format(n).replace(/\u00a0/g, " ");
const day = (iso: string) => iso.split("-").reverse().join("/");

const readInput = z.object({ locacao: z.string().trim().min(1).max(60) });
const writeInput = z.object({
  locacao: z.string().trim().min(1).max(60),
  cliente_id: z.string().trim().min(1).max(60),
  inicio: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  taxa: z.number().min(0).max(10000).optional(),
});

async function rentalOf(ref: string) {
  const r = await prisma.rental.findFirst({
    where: { OR: [{ id: ref }, { code: ref.toUpperCase() }] },
    select: { id: true, code: true },
  });
  if (!r) throw new ValidationError("Locação não encontrada.");
  return r;
}

const FEE_LABEL = { PENDING: "entra na próxima cobrança de aluguel", APPLIED: "já cobrada", NONE: "sem taxa" } as const;

export const ADDITIONAL_DRIVER_TOOLS: AiTool[] = [
  {
    name: "condutores_adicionais",
    title: "Ver condutores adicionais",
    description:
      "Os condutores adicionais (devedores solidários) de uma locação: nome, CNH válida ou não, desde quando e a taxa de inclusão (pendente na próxima cobrança de aluguel ou já cobrada). Não traz CPF.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: { locacao: { type: "string", description: "Código (LOC-…) ou id da locação" } },
      required: ["locacao"],
    },
    async run(input) {
      const { locacao } = parse(readInput, input);
      const r = await rentalOf(locacao);
      const list = await additionalDriversView(r.id);
      return {
        locacao: r.code,
        condutores: list.map((d) => ({
          cliente_id: d.customer?.id ?? null,
          nome: d.customer?.name ?? "(cadastro não encontrado)",
          cnh_valida: d.customer?.cnhValid ?? false,
          desde: day(d.startsAt),
          taxa: money(d.feeAmount),
          situacao_da_taxa: FEE_LABEL[d.feeStatus],
        })),
      };
    },
  },
];

export const ADDITIONAL_DRIVER_WRITE_TOOLS: AiTool[] = [
  {
    name: "incluir_condutor_adicional",
    title: "Incluir condutor adicional",
    description:
      "Inclui um CLIENTE como condutor adicional autorizado e devedor solidário de uma locação (pode haver vários). Se a pessoa ainda não está no sistema, cadastre antes com cadastrar_cliente a partir dos documentos (vira pré-cadastro); se já é cliente (até de outra locação), use o id de buscar_clientes. Exige CNH válida. A taxa única (padrão R$ 50,00) entra UMA vez, na próxima cobrança de aluguel emitida, discriminada na descrição. Não dá para remover depois. Depois de incluir, o contrato novo (abrir_rascunho_contrato) já sai com o condutor e as cláusulas dele, e ele assina junto. Não grava na hora: devolve uma prévia e só inclui depois que a pessoa confirmar.",
    kind: "write",
    defaultOn: true,
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        locacao: { type: "string", description: "Código (LOC-…) ou id da locação" },
        cliente_id: { type: "string", description: "Id do cliente que será condutor adicional" },
        inicio: { type: "string", description: "AAAA-MM-DD, a partir de quando vale (padrão: hoje)" },
        taxa: { type: "number", description: "Taxa única de inclusão em reais (padrão 50; 0 = sem taxa)" },
      },
      required: ["locacao", "cliente_id"],
    },
    async prepare(input) {
      const data = parse(writeInput, input);
      const r = await rentalOf(data.locacao);
      const { customer, startsAt, feeAmount } = await container.additionalDrivers.check(r.id, {
        customerId: data.cliente_id,
        startsAt: data.inicio ?? null,
        feeAmount: data.taxa ?? null,
      });
      return {
        summary: `Incluir ${customer.name} como condutor adicional da ${r.code}`,
        details: {
          Locação: r.code,
          "Condutor adicional e devedor solidário": customer.name,
          "A partir de": day(startsAt),
          Taxa: feeAmount > 0 ? `${money(feeAmount)}, uma vez, na próxima cobrança de aluguel` : "sem taxa",
          Atenção: "não dá para remover depois",
        },
        payload: { ...data, locacao: r.id, inicio: startsAt, taxa: feeAmount },
      };
    },
    async execute(payload, ctx) {
      const data = parse(writeInput, payload);
      await container.additionalDrivers.add(
        data.locacao,
        { customerId: data.cliente_id, startsAt: data.inicio ?? null, feeAmount: data.taxa ?? null },
        ctx.userId ?? null,
      );
      const list = await additionalDriversView(data.locacao);
      return {
        incluido: true,
        condutores: list.map((d) => d.customer?.name ?? "?"),
        proximo_passo: "Rascunho do contrato desta locação, se havia, foi refeito do modelo já com o condutor (o texto anterior fica no histórico). Revise o rascunho, gere o contrato e mande para assinatura de todos.",
      };
    },
  },
];
