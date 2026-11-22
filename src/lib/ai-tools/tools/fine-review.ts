import { z } from "zod";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { type AiTool, parse } from "../shared";

const brDay = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "—");

/** Late fees above the rule (2%) and giving the excess back — chat + MCP. */
export const FINE_REVIEW_TOOLS: AiTool[] = [
  {
    name: "multas_acima_da_regra",
    title: "Multas acima da regra (a ajustar ou devolver)",
    description:
      'Use para "quem pagou multa a mais?", "tem cobrança com multa de 10%?", "quanto devolver ao Fulano?". Lista as cobranças com multa acima da regra (2%): em_aberto (dá para ajustar a multa antes de vencer; vencida já pode ter a diferença descontada na próxima cobrança) e pagas (quanto foi cobrado de multa/juros, quanto a regra cobraria pelo mesmo atraso e quanto devolver), com o desconto já dado (pendente para a próxima cobrança ou aplicado). Os valores vêm prontos: não recalcule. Para devolver: descontar_multa_a_mais.',
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: { type: "object", properties: {} },
    async run() {
      const items = await container.chargeDiscounts.list();
      return {
        regra_multa_percentual: 2,
        em_aberto: items
          .filter((i) => i.review.kind === "open")
          .map((i) => ({
            cobranca_id: i.paymentId,
            cliente: i.customerName,
            locacao: i.rentalCode,
            vencimento: brDay(i.dueDate),
            valor: i.amount,
            multa_atual_percentual: i.review.finePercent,
            vencida: i.review.kind === "open" && i.review.overdue,
            ...(i.review.kind === "open" && i.review.overdue
              ? {
                  multa_a_mais: i.review.excess,
                  desconto: i.discount
                    ? i.discount.status === "APPLIED"
                      ? "já aplicado na próxima cobrança"
                      : "pendente: entra na próxima cobrança"
                    : "ainda não dado",
                  observacao:
                    "Vencida: o Asaas não deixa mudar a multa, mas a diferença (multa_a_mais) já pode ir de desconto na próxima cobrança com descontar_multa_a_mais.",
                }
              : {}),
          })),
        pagas_com_multa_a_mais: items.flatMap((i) =>
          i.review.kind === "paid"
            ? [
                {
                  cobranca_id: i.paymentId,
                  cliente: i.customerName,
                  locacao: i.rentalCode,
                  vencimento: brDay(i.dueDate),
                  pago_em: brDay(i.paidAt),
                  multa_e_juros_cobrados: i.review.charged,
                  pela_regra: i.review.allowed,
                  a_devolver: i.review.excess,
                  desconto: i.discount
                    ? i.discount.status === "APPLIED"
                      ? "já aplicado na próxima cobrança"
                      : "pendente: entra na próxima cobrança"
                    : "ainda não dado",
                },
              ]
            : [],
        ),
      };
    },
  },
];

export const FINE_REVIEW_WRITE_TOOLS: AiTool[] = [
  {
    name: "descontar_multa_a_mais",
    title: "Devolver a multa cobrada a mais (desconto na próxima cobrança)",
    description:
      "Dá de desconto, na PRÓXIMA cobrança de aluguel da locação, a multa/juros cobrados acima da regra (2%) numa cobrança paga, ou a diferença da multa de uma cobrança VENCIDA ainda em aberto (adiantado, porque o Asaas não deixa mudar a multa dela). Pegue o cobranca_id em multas_acima_da_regra. Se a próxima cobrança já existe, o valor dela cai na hora (no Asaas também); senão, o robô a emite já com o desconto. Entra também um desconto no aluguel com o mesmo valor, para o extrato fechar. Uma vez por cobrança. Não grava na hora: devolve uma prévia e só faz depois que a pessoa confirmar.",
    kind: "write",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: { cobranca_id: { type: "string", description: "Id da cobrança paga com multa a mais" } },
      required: ["cobranca_id"],
    },
    async prepare(raw) {
      const { cobranca_id } = parse(z.object({ cobranca_id: z.string().trim().min(1).max(60) }), raw);
      const item = (await container.chargeDiscounts.list()).find((i) => i.paymentId === cobranca_id);
      if (item?.review.kind === "open" && item.review.overdue) {
        if (item.discount) throw new ValidationError("A multa a mais dessa cobrança já foi descontada.");
        return {
          summary: `Descontar R$ ${item.review.excess.toFixed(2).replace(".", ",")} na próxima cobrança de ${item.customerName ?? "cliente"} (${item.rentalCode ?? "locação"})`,
          details: {
            Cliente: item.customerName ?? "—",
            Locação: item.rentalCode ?? "—",
            Cobrança: `R$ ${item.amount.toFixed(2).replace(".", ",")}, venceu ${brDay(item.dueDate)}, em aberto com multa de ${item.review.finePercent}%`,
            "Desconto na próxima cobrança (diferença da multa)": item.review.excess,
          },
          payload: { paymentId: item.paymentId },
        };
      }
      if (!item || item.review.kind !== "paid") {
        throw new ValidationError("Essa cobrança não tem multa paga acima da regra nem está vencida com multa acima da regra (veja multas_acima_da_regra).");
      }
      if (item.discount) throw new ValidationError("A multa a mais dessa cobrança já foi descontada.");
      return {
        summary: `Descontar R$ ${item.review.excess.toFixed(2).replace(".", ",")} na próxima cobrança de ${item.customerName ?? "cliente"} (${item.rentalCode ?? "locação"})`,
        details: {
          Cliente: item.customerName ?? "—",
          Locação: item.rentalCode ?? "—",
          Cobrança: `vencimento ${brDay(item.dueDate)}, paga em ${brDay(item.paidAt)}`,
          "Multa e juros cobrados": item.review.charged,
          "Pela regra (2%)": item.review.allowed,
          "Desconto na próxima cobrança": item.review.excess,
        },
        payload: { paymentId: item.paymentId },
      };
    },
    async execute(payload, ctx) {
      const { paymentId } = payload as { paymentId: string };
      const done = await container.chargeDiscounts.discountNext(paymentId, ctx.userId);
      return {
        desconto: done.amount,
        situacao:
          done.status === "APPLIED"
            ? "aplicado: a próxima cobrança já saiu com o desconto"
            : "pendente: a próxima cobrança vai sair com o desconto",
      };
    },
  },
];
