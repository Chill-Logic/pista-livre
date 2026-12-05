import { z } from "zod";
import { MAINTENANCE_RULE_LABELS, MAINTENANCE_RULES, type MaintenanceRule } from "@/core/rentals/rental.entity";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { type AiTool, parse } from "../shared";

const RULE_BY_WORD: Record<string, MaintenanceRule> = {
  empresa: "COMPANY",
  cliente_cuida_do_oleo: "CUSTOMER_OIL",
};

const input = z.object({
  locacao: z.string().trim().min(1).max(60),
  regra: z.enum(["empresa", "cliente_cuida_do_oleo"]),
});

/** What the change does to the customer's portal (shown in the preview). */
const EFFECT: Record<MaintenanceRule, string> = {
  COMPANY: "o portal do cliente volta a mostrar o reembolso (ele registra o que pagou e pede de volta)",
  CUSTOMER_OIL:
    "o portal do cliente deixa de mostrar o reembolso (e não aceita pedido) e ganha \"Trocas de óleo\", onde ele registra cada troca com o km e a foto do painel",
};

export const MAINTENANCE_RULE_WRITE_TOOLS: AiTool[] = [
  {
    name: "definir_regra_de_manutencao",
    title: "Definir a regra de manutenção da locação",
    description:
      "Muda a regra de manutenção de uma locação: 'empresa' (a de sempre: a empresa arca com a manutenção e o cliente pede reembolso do que pagou) ou 'cliente_cuida_do_oleo' (o cliente paga as trocas de óleo e as corretivas; a empresa só a revisão por km e o desgaste natural — o portal esconde o reembolso e ganha 'Trocas de óleo'). Só muda o que o portal mostra dali em diante; o contrato assinado não muda. Não grava na hora: devolve uma prévia e só muda depois que a pessoa confirmar.",
    kind: "write",
    defaultOn: true,
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        locacao: { type: "string", description: "Código (LOC-…) ou id da locação" },
        regra: {
          type: "string",
          enum: ["empresa", "cliente_cuida_do_oleo"],
          description: "'empresa' ou 'cliente_cuida_do_oleo'",
        },
      },
      required: ["locacao", "regra"],
    },
    async prepare(raw) {
      const data = parse(input, raw);
      const r = await prisma.rental.findFirst({
        where: { OR: [{ id: data.locacao }, { code: data.locacao.toUpperCase() }] },
        select: { id: true, code: true, maintenanceRule: true, customer: { select: { name: true } } },
      });
      if (!r) throw new ValidationError("Locação não encontrada.");
      const rule = RULE_BY_WORD[data.regra];
      if (r.maintenanceRule === rule) {
        throw new ValidationError(`A ${r.code} já está com a regra "${MAINTENANCE_RULE_LABELS[rule]}".`);
      }
      return {
        summary: `Mudar a regra de manutenção da ${r.code} para "${MAINTENANCE_RULE_LABELS[rule]}"`,
        details: {
          Locação: `${r.code} · ${r.customer.name}`,
          "Regra atual": MAINTENANCE_RULE_LABELS[r.maintenanceRule],
          "Regra nova": MAINTENANCE_RULE_LABELS[rule],
          "O que muda": EFFECT[rule],
          Observação: "o contrato assinado não muda",
        },
        payload: { locacao: r.id, regra: rule },
      };
    },
    async execute(payload) {
      const data = parse(
        z.object({ locacao: z.string().min(1), regra: z.enum(MAINTENANCE_RULES) }),
        payload,
      );
      const rental = await container.rentals.setMaintenanceRule(data.locacao, data.regra);
      return { locacao: rental.code, regra: MAINTENANCE_RULE_LABELS[rental.maintenanceRule] };
    },
  },
];
