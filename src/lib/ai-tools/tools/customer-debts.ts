import { z } from "zod";
import { NotFoundError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { customerDebtsView } from "../customer-debts-view";
import { type AiTool, parse } from "../shared";

const input = z.object({ cliente: z.string().trim().min(1).max(80) });

/** What a customer owes in full (the "Débitos do cliente" card) — chat + MCP. */
export const CUSTOMER_DEBT_TOOLS: AiTool[] = [
  {
    name: "debitos_do_cliente",
    title: "Débitos do cliente (quanto ele deve)",
    description:
      'Use para "quanto o Fulano deve?", "débitos do Fulano", "saldo devedor do cliente", "o sinistro dele já foi pago?". Devolve EXATAMENTE o card "Débitos do cliente" da ficha: saldo devedor total, o aluguel em aberto de cada locação encerrada (pelo extrato, não pela soma das cobranças) e cada débito (sinistro, avaria, multa, acerto…) com valor original, quanto já foi pago pela parte da diária e direto, quanto falta, data do fato e "abate desde". Repasse os números como vêm; não some. Para o aluguel de locação ATIVA, use também situacao_do_aluguel. cliente = id (de buscar_clientes) ou o nome.',
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: { cliente: { type: "string", description: "Id do cliente ou o nome" } },
      required: ["cliente"],
    },
    async run(raw) {
      const { cliente } = parse(input, raw);
      const byId = await prisma.customer.findUnique({ where: { id: cliente }, select: { id: true, name: true } });
      const found = byId
        ? [byId]
        : await prisma.customer.findMany({
            where: { name: { contains: cliente, mode: "insensitive" } },
            select: { id: true, name: true },
            take: 6,
          });
      if (found.length === 0) throw new NotFoundError("Cliente não encontrado. Tente buscar_clientes.");
      if (found.length > 1) {
        return {
          aviso: "Mais de um cliente com esse nome: pergunte qual (ou use o id).",
          clientes: found.map((c) => ({ id: c.id, nome: c.name })),
        };
      }
      const [customer] = found;
      return { cliente: customer.name, ...customerDebtsView(await container.customerDebts.overview(customer.id)) };
    },
  },
];
