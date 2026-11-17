import { z } from "zod";
import { paymentLinkState } from "@/core/payment-links/payment-link.entity";
import { ValidationError } from "@/core/shared/errors";
import { env } from "@/infra/config/env";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { type AiTool, parse } from "../shared";

const brl = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const brDay = (d: Date | string) =>
  new Date(d).toISOString().slice(0, 10).split("-").reverse().join("/");
const payUrl = (token: string) =>
  `${env.SPA_CLIENTE_URL.replace(/\/$/, "")}/pagar/${encodeURIComponent(token)}`;
const CONFIRM_NOTE =
  "Não grava na hora: devolve uma prévia, e a ação só acontece depois que a pessoa confirmar.";

async function rentalOf(locacao: string) {
  const rental = await prisma.rental.findFirst({
    where: { OR: [{ id: locacao }, { code: locacao.toUpperCase() }] },
    select: { id: true, code: true, customer: { select: { name: true } } },
  });
  if (!rental)
    throw new ValidationError(
      "Locação não encontrada (use o id ou o código LOC-...).",
    );
  return rental;
}

const input = z.object({
  locacao: z.string().trim().min(1).max(60),
  valor: z.number().positive().optional(),
  aceita_cartao: z.boolean().optional(),
  aceita_parcelamento: z.boolean().optional(),
  repassar_taxas: z.boolean().optional(),
  repassar_parcelamento: z.boolean().optional(),
  repassar_antecipacao: z.boolean().optional(),
});

/** Link de pagamento do saldo devedor (checkout PIX/cartão, sem login). */
export const PAYMENT_LINK_TOOLS: AiTool[] = [
  {
    name: "links_de_pagamento",
    title: "Links de pagamento da locação",
    description:
      "Os links públicos de pagamento do saldo devedor de uma locação (checkout PIX ou cartão, sem login): o aberto e os anteriores, com valor, validade, situação (aberto, vencido, pago, cancelado), como foi pago e o link para mandar ao cliente. Também traz o saldo devedor de hoje e quantas cobranças em aberto seriam agrupadas num link novo.",
    kind: "read",
    channels: ["chat", "mcp"],
    defaultOff: true,
    inputSchema: {
      type: "object",
      properties: {
        locacao: { type: "string", description: "Id ou código (LOC-...)" },
      },
      required: ["locacao"],
    },
    async run(raw) {
      const { locacao } = parse(input.pick({ locacao: true }), raw);
      const rental = await rentalOf(locacao);
      const [preview, links] = await Promise.all([
        container.paymentLinks.preview(rental.id),
        container.paymentLinks.listByRental(rental.id),
      ]);
      const now = new Date();
      return {
        locacao: rental.code,
        saldo_devedor_hoje: preview.balance,
        multa_e_juros_das_vencidas: preview.surcharge,
        valor_de_um_link_novo: preview.total,
        cobrancas_que_seriam_agrupadas: preview.charges.length,
        no_saldo_sem_cobranca: preview.uncharged.map((u) => ({ de: u.from, ate: u.to, valor: u.amount })),
        links: links.map((l) => ({
          situacao: {
            OPEN: "aberto",
            EXPIRED: "vencido",
            PAID: "pago",
            CANCELED: "cancelado",
          }[paymentLinkState(l, now)],
          valor: l.amount,
          vale_ate: l.expiresAt ? l.expiresAt.toISOString().slice(0, 10) : null,
          link: l.status === "OPEN" ? payUrl(l.token) : null,
          pago_com:
            l.paidMethod === "PIX"
              ? "PIX"
              : l.paidMethod === "CREDIT_CARD"
                ? `cartão ${l.installments}×`
                : null,
          pago_em: l.paidAt ? l.paidAt.toISOString().slice(0, 10) : null,
          total_no_cartao: l.grossAmount,
          cobrancas_agrupadas: l.groupedCharges.length,
        })),
      };
    },
  },
  {
    name: "link_de_pagamento_da_cobranca",
    title: "Link de pagamento de uma cobrança",
    savesRecord: true,
    description:
      "O link público de pagamento (sem login) de UMA cobrança do Asaas em aberto — para mandar ao cliente pagar por PIX e, se a cobrança aceita cartão, no cartão com os juros do parcelamento por conta dele. Ache a cobrança com buscar_cobrancas (id). O link é criado na primeira vez e é sempre o mesmo depois; não vence (vale enquanto a cobrança estiver em aberto). Ligar/desligar o cartão é na tela da cobrança (Opções › Aceitar cartão).",
    kind: "read",
    channels: ["chat", "mcp"],
    defaultOff: true,
    inputSchema: {
      type: "object",
      properties: {
        cobranca_id: {
          type: "string",
          description: "Id da cobrança (de buscar_cobrancas)",
        },
      },
      required: ["cobranca_id"],
    },
    async run(raw, ctx) {
      const { cobranca_id } = parse(
        z.object({ cobranca_id: z.string().trim().min(1).max(60) }),
        raw,
      );
      const link = await container.paymentLinks.linkForCharge(
        cobranca_id,
        ctx.userId,
      );
      const charge = await container.billing.findPaymentById(cobranca_id);
      return {
        link: payUrl(link.token),
        aceita_cartao: charge?.acceptsCard ?? false,
        descricao: link.description,
      };
    },
  },
];

export const PAYMENT_LINK_WRITE_TOOLS: AiTool[] = [
  {
    name: "cobrar_saldo_devedor",
    title: "Cobrar o saldo devedor (link de pagamento)",
    description: `Gera o link público de pagamento do SALDO DEVEDOR de uma locação (checkout sem login, vale 7 dias): o cliente paga por PIX (copia e cola) e, se a pessoa pedir (aceita_cartao), também no cartão com os juros do parcelamento por conta dele. O valor é o saldo do sistema (o mesmo de situacao_do_aluguel); valor só se a pessoa pedir outro. As cobranças de aluguel em aberto da locação são AGRUPADAS: removidas no Asaas (dá para restaurar lá) e listadas no link. Uma locação tem no máximo um link aberto. Depois de gerado, mande o link à pessoa (e sugira a mensagem para o WhatsApp do cliente). ${CONFIRM_NOTE}`,
    kind: "write",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        locacao: { type: "string", description: "Id ou código (LOC-...)" },
        valor: {
          type: "number",
          description: "Só se a pessoa pedir um valor diferente do saldo",
        },
        aceita_cartao: {
          type: "boolean",
          description: "Oferecer cartão no link (padrão: não, só PIX)",
        },
        aceita_parcelamento: {
          type: "boolean",
          description:
            "Com cartão: deixar parcelar (padrão: não, só cartão à vista)",
        },
        repassar_taxas: {
          type: "boolean",
          description:
            "Com cartão: as taxas vão para o cliente (padrão: sim). false = a empresa absorve",
        },
        repassar_parcelamento: {
          type: "boolean",
          description:
            "Com repasse: o que o parcelado cobra a mais que o à vista (padrão: sim)",
        },
        repassar_antecipacao: {
          type: "boolean",
          description: "Com repasse: a taxa de antecipação (padrão: não — marque só se for antecipar)",
        },
      },
      required: ["locacao"],
    },
    async prepare(raw) {
      const data = parse(input, raw);
      const rental = await rentalOf(data.locacao);
      const preview = await container.paymentLinks.preview(rental.id);
      if (preview.openLink) {
        throw new ValidationError(
          `A ${rental.code} já tem um link aberto (vale até ${preview.openLink.expiresAt ? brDay(preview.openLink.expiresAt) : "—"}): renove ou cancele na tela da locação.`,
        );
      }
      const amount = data.valor ?? preview.total;
      if (!(amount > 0))
        throw new ValidationError(
          `A ${rental.code} não tem saldo devedor para cobrar.`,
        );
      return {
        summary: `Gerar o link de pagamento de ${brl(amount)} para ${rental.customer.name} (${rental.code})`,
        details: {
          Locação: rental.code,
          Cliente: rental.customer.name,
          Valor: data.valor
            ? `${brl(amount)} (o sistema calcula ${brl(preview.total)})`
            : preview.surcharge > 0
              ? `${brl(amount)} (saldo ${brl(preview.balance)} + multa e juros das vencidas ${brl(preview.surcharge)})`
              : brl(amount),
          "Formas de pagamento": data.aceita_cartao
            ? data.aceita_parcelamento
              ? "PIX ou cartão parcelado"
              : "PIX ou cartão à vista"
            : "Só PIX (para aceitar cartão, peça)",
          ...(data.aceita_cartao
            ? {
                "Taxas do cartão":
                  data.repassar_taxas === false
                    ? "a empresa absorve (o cliente paga só o valor)"
                    : `repassadas ao cliente${data.repassar_parcelamento === false ? " (menos o a mais do parcelado)" : ""}${data.repassar_antecipacao === true ? " (com a antecipação)" : ""}`,
              }
            : {}),
          Validade: "7 dias (renovável na tela da locação)",
          "Cobranças agrupadas (removidas no Asaas)": preview.charges.length
            ? preview.charges
                .map(
                  (c) =>
                    `${c.dueDate ? brDay(c.dueDate) : "?"} · ${brl(c.amount)}`,
                )
                .join(", ")
            : "nenhuma",
        },
        payload: {
          rentalId: rental.id,
          amount: data.valor ?? null,
          acceptsCard: data.aceita_cartao ?? false,
          cardInstallments:
            (data.aceita_cartao ?? false) &&
            (data.aceita_parcelamento ?? false),
          cardPassFees: data.repassar_taxas ?? true,
          cardPassInstallmentFee: data.repassar_parcelamento ?? true,
          cardPassAnticipation: data.repassar_antecipacao ?? false,
        },
      };
    },
    async execute(payload, ctx) {
      const {
        rentalId,
        amount,
        acceptsCard,
        cardInstallments,
        cardPassFees,
        cardPassInstallmentFee,
        cardPassAnticipation,
      } = payload as {
        rentalId: string;
        amount: number | null;
        acceptsCard: boolean;
        cardInstallments?: boolean;
        cardPassFees?: boolean;
        cardPassInstallmentFee?: boolean;
        cardPassAnticipation?: boolean;
      };
      const link = await container.paymentLinks.create({
        rentalId,
        amount,
        acceptsCard,
        cardInstallments: cardInstallments ?? false,
        cardPassFees: cardPassFees ?? true,
        cardPassInstallmentFee: cardPassInstallmentFee ?? true,
        cardPassAnticipation: cardPassAnticipation ?? false,
        userId: ctx.userId,
      });
      return {
        link: payUrl(link.token),
        valor: link.amount,
        vale_ate: link.expiresAt
          ? link.expiresAt.toISOString().slice(0, 10)
          : null,
        cobrancas_agrupadas: link.groupedCharges.length,
      };
    },
  },
];
