import { z } from "zod";
import { allowsReimbursement, MAINTENANCE_RULE_LABELS, MAINTENANCE_RULES, type MaintenanceRule } from "@/core/rentals/rental.entity";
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
  pode_pedir_reembolso: z.boolean().optional(),
});

/** What the change does to the customer's portal (shown in the preview). */
function effect(rule: MaintenanceRule, refunds: boolean): string {
  if (rule === "COMPANY") {
    return "o portal do cliente mostra o reembolso (ele registra o que pagou e pede de volta)";
  }
  const oil =
    "o portal do cliente mostra \"Trocas de óleo\" (com um aviso na tela inicial), onde ele registra cada troca com o km e a foto do painel";
  return refunds
    ? `${oil}, e ele pode pedir reembolso do que a equipe autorizou (o óleo continua por conta dele)`
    : `${oil}, e não aceita pedido de reembolso`;
}

const yesNo = (v: boolean) => (v ? "sim" : "não");

export const MAINTENANCE_RULE_WRITE_TOOLS: AiTool[] = [
  {
    name: "definir_regra_de_manutencao",
    title: "Definir a regra de manutenção da locação",
    description:
      "Muda a regra de manutenção de uma locação: 'empresa' (a de sempre: a empresa arca com a manutenção e o cliente pede reembolso do que pagou) ou 'cliente_cuida_do_oleo' (o cliente paga as trocas de óleo e as corretivas; a empresa só a revisão por km e o desgaste natural — o portal ganha 'Trocas de óleo' e esconde o reembolso, a não ser com pode_pedir_reembolso = true, para despesa que a equipe autorizou). Para ligar ou desligar só o reembolso, repita a regra atual com pode_pedir_reembolso. Só muda o que o portal mostra dali em diante; o contrato assinado não muda. Não grava na hora: devolve uma prévia e só muda depois que a pessoa confirmar.",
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
        pode_pedir_reembolso: {
          type: "boolean",
          description:
            "Só na regra 'cliente_cuida_do_oleo': o cliente pode pedir reembolso do que a equipe autorizou? Sem informar, fica como está (desligado ao trocar de regra). Na 'empresa' é sempre sim.",
        },
      },
      required: ["locacao", "regra"],
    },
    async prepare(raw) {
      const data = parse(input, raw);
      const r = await prisma.rental.findFirst({
        where: { OR: [{ id: data.locacao }, { code: data.locacao.toUpperCase() }] },
        select: { id: true, code: true, maintenanceRule: true, reimbursementAllowed: true, customer: { select: { name: true } } },
      });
      if (!r) throw new ValidationError("Locação não encontrada.");
      const rule = RULE_BY_WORD[data.regra];
      if (rule === "COMPANY" && data.pode_pedir_reembolso === false) {
        throw new ValidationError("Com a regra \"Empresa arca com a manutenção\" o cliente sempre pode pedir reembolso.");
      }
      const refundsNow = allowsReimbursement(r);
      const stored = rule === "CUSTOMER_OIL" && (data.pode_pedir_reembolso ?? r.reimbursementAllowed);
      const refunds = allowsReimbursement({ maintenanceRule: rule, reimbursementAllowed: stored });
      if (r.maintenanceRule === rule && refundsNow === refunds) {
        throw new ValidationError(
          `A ${r.code} já está com a regra "${MAINTENANCE_RULE_LABELS[rule]}" (pode pedir reembolso: ${yesNo(refunds)}).`,
        );
      }
      return {
        summary:
          r.maintenanceRule === rule
            ? `${refunds ? "Liberar" : "Desligar"} o pedido de reembolso na ${r.code}`
            : `Mudar a regra de manutenção da ${r.code} para "${MAINTENANCE_RULE_LABELS[rule]}"`,
        details: {
          Locação: `${r.code} · ${r.customer.name}`,
          "Regra atual": MAINTENANCE_RULE_LABELS[r.maintenanceRule],
          "Regra nova": MAINTENANCE_RULE_LABELS[rule],
          "Pode pedir reembolso": `${yesNo(refundsNow)} → ${yesNo(refunds)}`,
          "O que muda": effect(rule, refunds),
          Observação: "o contrato assinado não muda",
        },
        payload: { locacao: r.id, regra: rule, reembolso: stored },
      };
    },
    async execute(payload) {
      const data = parse(
        z.object({ locacao: z.string().min(1), regra: z.enum(MAINTENANCE_RULES), reembolso: z.boolean().optional() }),
        payload,
      );
      const rental = await container.rentals.setMaintenanceRule(data.locacao, data.regra, data.reembolso);
      return {
        locacao: rental.code,
        regra: MAINTENANCE_RULE_LABELS[rental.maintenanceRule],
        cliente_pode_pedir_reembolso: allowsReimbursement(rental),
      };
    },
  },
];
