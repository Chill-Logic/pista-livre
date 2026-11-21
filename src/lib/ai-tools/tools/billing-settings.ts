import { LATE_FEE_RULES } from "@/core/payments/payment.entity";
import { z } from "zod";
import { cardInstallmentOptions } from "@/core/payment-links/payment-link.entity";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { type AiTool, parse } from "../shared";

const brl = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const brDay = (d: string) => d.split("-").reverse().join("/");
const CONFIRM_NOTE =
  "Não grava na hora: devolve uma prévia, e a ação só acontece depois que a pessoa confirmar.";
const yesNo = (v: boolean) => (v ? "sim" : "não");

async function rentalOf(locacao: string) {
  const rental = await prisma.rental.findFirst({
    where: { OR: [{ id: locacao }, { code: locacao.toUpperCase() }] },
    select: {
      id: true,
      code: true,
      ratePeriod: true,
      billingWaivedDays: true,
      customer: { select: { name: true } },
    },
  });
  if (!rental)
    throw new ValidationError(
      "Locação não encontrada (use o id ou o código LOC-...).",
    );
  return rental;
}

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use AAAA-MM-DD");

/** Juros do cartão (leitura): a tabela, a antecipação e o efeito num valor. */
export const BILLING_SETTINGS_TOOLS: AiTool[] = [
  {
    name: "regras_de_cobranca",
    title: "Regras de cobrança (multa e juros)",
    description:
      'Use para "qual a multa por atraso?", "quanto de juros cobramos?", "a diária tem multa?". As regras que toda cobrança nova usa e que a cláusula de atraso do contrato lê (Configurações › Regras de cobrança): multa em %, juros em % ao mês, desde quando contam e a exceção da diária. Cada cobrança guarda a multa/juros com que foi emitida: para uma cobrança específica, ver_cobranca.',
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: { type: "object", properties: {} },
    async run() {
      return {
        multa_percentual: LATE_FEE_RULES.finePercent,
        juros_percentual_ao_mes: LATE_FEE_RULES.interestPercentPerMonth,
        desde: LATE_FEE_RULES.from,
        diaria_sem_multa_nem_juros: LATE_FEE_RULES.dailyRentExempt,
        observacoes: LATE_FEE_RULES.notes,
      };
    },
  },
  {
    name: "juros_do_cartao",
    title: "Juros e taxas do cartão",
    description:
      "As taxas do cartão no link de pagamento (Configurações › Juros do cartão): as faixas de parcelas (percentual + taxa fixa por parcela), a antecipação em % ao mês (à vista e parcelado) e quanto o cliente pagaria num valor, em cada número de parcelas, com tudo repassado. Cada cobrança decide se repassa (repassar taxas, parcelamento, antecipação): veja ver_cobranca. Os totais vêm prontos: não recalcule.",
    kind: "read",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        valor: {
          type: "number",
          description: "Valor para o exemplo (padrão: R$ 1.000)",
        },
      },
    },
    async run(raw) {
      const { valor } = parse(
        z.object({ valor: z.number().positive().optional() }),
        raw,
      );
      const amount = valor ?? 1000;
      const [bands, anticipation, isDefault] = await Promise.all([
        container.paymentLinks.cardFeeBands(),
        container.paymentLinks.cardAnticipation(),
        container.paymentLinks.cardFeeBandsAreDefault(),
      ]);
      return {
        tabela_padrao: isDefault,
        faixas: bands.map((b) => ({
          parcelas: b.from === b.to ? `${b.from}×` : `${b.from}× a ${b.to}×`,
          percentual: b.percent,
          taxa_por_parcela: b.fixedPerInstallment,
        })),
        antecipacao_ao_mes: {
          a_vista: anticipation.single,
          parcelado: anticipation.installments,
        },
        exemplo: {
          valor: amount,
          opcoes: cardInstallmentOptions(amount, bands, 0, anticipation).map(
            (o) => ({
              parcelas: o.installments,
              total: o.total,
              parcela: o.perInstallment,
              acrescimo: o.interest,
            }),
          ),
        },
      };
    },
  },
];

const waiveInput = z.object({
  locacao: z.string().trim().min(1).max(60),
  dia: isoDay,
  motivo: z.string().trim().max(200).optional(),
  desfazer: z.boolean().optional(),
});

const notificationsInput = z.object({
  cliente: z.string().trim().min(1).max(60),
  desligar: z.boolean(),
});

const cardInput = z.object({
  cobranca: z.string().trim().min(1).max(60),
  aceita_cartao: z.boolean(),
  aceita_parcelamento: z.boolean().optional(),
  repassar_taxas: z.boolean().optional(),
  repassar_parcelamento: z.boolean().optional(),
  repassar_antecipacao: z.boolean().optional(),
});

export const BILLING_SETTINGS_WRITE_TOOLS: AiTool[] = [
  {
    name: "abonar_dia",
    title: "Abonar (ou desfazer o abono de) um dia do aluguel",
    description: `Abona um dia de uma locação: o dia não é cobrado nem conta no saldo. Na diária some a diária; no semanal/mensal some a fração do dia (valor ÷ dias do ciclo) — ex.: locação mensal encerrada com o veículo devolvido cedo no último dia. desfazer = volta a cobrar o dia. Abone ANTES de gerar o link de pagamento do saldo (o link guarda o valor de quando foi gerado). Confira o saldo depois em situacao_do_aluguel. ${CONFIRM_NOTE}`,
    kind: "write",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        locacao: { type: "string", description: "Id ou código (LOC-...)" },
        dia: { type: "string", description: "AAAA-MM-DD" },
        motivo: { type: "string", description: "Ex.: devolveu cedo" },
        desfazer: {
          type: "boolean",
          description: "true = desfaz o abono (volta a cobrar o dia)",
        },
      },
      required: ["locacao", "dia"],
    },
    async prepare(raw) {
      const data = parse(waiveInput, raw);
      const rental = await rentalOf(data.locacao);
      const waived =
        (rental.billingWaivedDays as { date: string }[] | null) ?? [];
      const already = waived.some((d) => d.date === data.dia);
      if (data.desfazer && !already)
        throw new ValidationError(
          `${brDay(data.dia)} não está abonado na ${rental.code}.`,
        );
      if (!data.desfazer && already)
        throw new ValidationError(
          `${brDay(data.dia)} já está abonado na ${rental.code}.`,
        );
      return {
        summary: data.desfazer
          ? `Voltar a cobrar ${brDay(data.dia)} na ${rental.code} (${rental.customer.name})`
          : `Abonar ${brDay(data.dia)} na ${rental.code} (${rental.customer.name})`,
        details: {
          Locação: rental.code,
          Cliente: rental.customer.name,
          Dia: brDay(data.dia),
          ...(data.desfazer ? {} : { Motivo: data.motivo || "—" }),
          Efeito:
            rental.ratePeriod === "DAILY"
              ? "A diária desse dia não é cobrada."
              : "Sai a fração do dia (valor ÷ dias do ciclo).",
        },
        payload: {
          rentalId: rental.id,
          date: data.dia,
          reason: data.motivo ?? null,
          undo: data.desfazer === true,
        },
      };
    },
    async execute(payload) {
      const { rentalId, date, reason, undo } = payload as {
        rentalId: string;
        date: string;
        reason: string | null;
        undo: boolean;
      };
      if (undo) await container.rentals.removeBillingWaivedDay(rentalId, date);
      else
        await container.rentals.addBillingWaivedDay(rentalId, {
          date,
          reason,
          showInReport: false,
        });
      return { ok: true, dia: date, abonado: !undo };
    },
  },
  {
    name: "desligar_notificacoes_do_cliente",
    title: "Desligar (ou religar) todas as notificações do cliente no Asaas",
    description: `Liga ou desliga, de uma vez, todos os avisos do Asaas para um cliente (e-mail, SMS, WhatsApp e ligação) — ex.: locação encerrada em negociação. Os avisos configurados ficam guardados e voltam ao religar; aplicar o modelo de avisos não religa. Veja o estado atual em notificacoes_do_cliente. ${CONFIRM_NOTE}`,
    kind: "write",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        cliente: {
          type: "string",
          description: "Id do cliente (pegue em buscar_clientes)",
        },
        desligar: {
          type: "boolean",
          description: "true = desliga tudo; false = religa",
        },
      },
      required: ["cliente", "desligar"],
    },
    async prepare(raw) {
      const data = parse(notificationsInput, raw);
      const customer = await prisma.customer.findUnique({
        where: { id: data.cliente },
        select: { id: true, name: true, asaasCustomerId: true },
      });
      if (!customer)
        throw new ValidationError(
          "Cliente não encontrado (use o id de buscar_clientes).",
        );
      if (!customer.asaasCustomerId) {
        throw new ValidationError(
          "Cliente ainda não vinculado ao Asaas: não há notificações para desligar.",
        );
      }
      return {
        summary: data.desligar
          ? `Desligar todas as notificações do Asaas de ${customer.name}`
          : `Religar as notificações do Asaas de ${customer.name}`,
        details: {
          Cliente: customer.name,
          Efeito: data.desligar
            ? "O Asaas para de mandar qualquer aviso de cobrança a ele (os avisos configurados ficam guardados)."
            : "Os avisos configurados voltam a valer.",
        },
        payload: { customerId: customer.id, disabled: data.desligar },
      };
    },
    async execute(payload) {
      const { customerId, disabled } = payload as {
        customerId: string;
        disabled: boolean;
      };
      await container.asaasNotificationTemplates.setDisabled(
        customerId,
        disabled,
      );
      return { ok: true, notificacoes_desligadas: disabled };
    },
  },
  {
    name: "cartao_da_cobranca",
    title: "Cartão no link de pagamento de uma cobrança",
    description: `Liga ou desliga o cartão no link de pagamento de uma cobrança (o PIX vale sempre) e como ele funciona: aceita_parcelamento (padrão: não, só à vista); repassar_taxas (a taxa do cartão vai para o cliente; padrão: sim — false = ele paga só o valor e a empresa absorve); com repassar_taxas, repassar_parcelamento (o que o parcelado cobra a mais que o à vista) e repassar_antecipacao (a taxa de antecipação; padrão: não — marque só quando a empresa for antecipar aquela venda). Campo ausente = mantém. Pegue o id da cobrança em buscar_cobrancas; depois, o link sai em link_de_pagamento_da_cobranca. ${CONFIRM_NOTE}`,
    kind: "write",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        cobranca: {
          type: "string",
          description: "Id da cobrança (buscar_cobrancas)",
        },
        aceita_cartao: { type: "boolean", description: "false = só PIX" },
        aceita_parcelamento: {
          type: "boolean",
          description: "Deixar parcelar no cartão",
        },
        repassar_taxas: {
          type: "boolean",
          description: "A taxa do cartão vai para o cliente",
        },
        repassar_parcelamento: {
          type: "boolean",
          description: "Com repasse: o a mais do parcelado",
        },
        repassar_antecipacao: {
          type: "boolean",
          description: "Com repasse: a taxa de antecipação",
        },
      },
      required: ["cobranca", "aceita_cartao"],
    },
    async prepare(raw) {
      const data = parse(cardInput, raw);
      const charge = await container.billing.findPaymentById(data.cobranca);
      if (!charge)
        throw new ValidationError(
          "Cobrança não encontrada (use o id de buscar_cobrancas).",
        );
      const next = {
        acceptsCard: data.aceita_cartao,
        installments:
          data.aceita_cartao &&
          (data.aceita_parcelamento ?? charge.cardInstallments),
        passFees: data.repassar_taxas ?? charge.cardPassFees,
        passInstallmentFee:
          data.repassar_parcelamento ?? charge.cardPassInstallmentFee,
        passAnticipation:
          data.repassar_antecipacao ?? charge.cardPassAnticipation,
      };
      return {
        summary: next.acceptsCard
          ? `Aceitar cartão na cobrança de ${brl(charge.amount)}`
          : `Deixar só PIX na cobrança de ${brl(charge.amount)}`,
        details: {
          Cobrança: `${charge.label ?? charge.purpose} · ${brl(charge.amount)}${charge.dueDate ? ` · vence ${brDay(charge.dueDate.toISOString().slice(0, 10))}` : ""}`,
          "Aceita cartão": yesNo(next.acceptsCard),
          ...(next.acceptsCard
            ? {
                Parcelamento: next.installments ? "sim" : "não (só à vista)",
                "Repassar taxas": yesNo(next.passFees),
                ...(next.passFees
                  ? {
                      ...(next.installments
                        ? {
                            "Repassa o a mais do parcelado": yesNo(
                              next.passInstallmentFee,
                            ),
                          }
                        : {}),
                      "Repassa a antecipação": yesNo(next.passAnticipation),
                    }
                  : {}),
              }
            : {}),
        },
        payload: { paymentId: charge.id, ...next },
      };
    },
    async execute(payload) {
      const p = payload as {
        paymentId: string;
        acceptsCard: boolean;
        installments: boolean;
        passFees: boolean;
        passInstallmentFee: boolean;
        passAnticipation: boolean;
      };
      await container.billing.setAcceptsCard(
        p.paymentId,
        p.acceptsCard,
        p.installments,
        {
          fees: p.passFees,
          installmentFee: p.passInstallmentFee,
          anticipation: p.passAnticipation,
        },
      );
      return { ok: true };
    },
  },
];
