import { container } from "@/infra/container";
import type { AiTool } from "../shared";

/**
 * The reconciliation suggestions of the Financeiro, read only: which pix of
 * the Inter look like which charge/daily rental. Accepting stays on screen
 * (Financeiro › Visão geral › "Pix para conciliar") — a person confirms money.
 */
export const RECONCILIATION_TOOLS: AiTool[] = [
  {
    name: "pix_para_conciliar",
    title: "Pix para conciliar",
    description:
      "Sugestões de conciliação dos últimos 15 dias: pix que caíram no Inter e a cobrança (ou a diária) que cada um provavelmente paga, casados pelo nome de quem pagou (o banco esconde o CPF). São só sugestões: quem confirma é a pessoa, na tela Financeiro › Visão geral › \"Pix para conciliar\" (botões Registrar pix / Dar baixa / Não é este / Ignorar pix). Valores prontos do servidor.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: { type: "object", properties: {} },
    async run() {
      const view = await container.reconciliation.suggestions();
      return {
        periodo: view.period,
        erro: view.error ?? undefined,
        sugestoes: view.suggestions.map((s) => {
          const t = s.targets[0];
          return {
            pix: { dia: s.credit.date, valor: s.credit.amount, pagador: s.credit.payerName },
            cliente: s.customer.name,
            confianca: s.confidence === "high" ? "alta" : "média (confira)",
            sugestao:
              t.kind === "receipt"
                ? { acao: "registrar pix recebido na diária", locacao: t.rentalCode }
                : {
                    acao: "dar baixa na cobrança",
                    cobranca: t.label,
                    valor_da_cobranca: t.chargeAmount,
                    vencimento: t.dueDate,
                    locacao: t.rentalCode,
                    valor_igual: t.exact,
                  },
            outras_opcoes: s.targets.length - 1,
          };
        }),
      };
    },
  },
];
