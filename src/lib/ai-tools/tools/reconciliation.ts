import { ValidationError } from "@/core/shared/errors";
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
      "Sugestões de conciliação dos últimos 15 dias: pix que caíram no Inter e a cobrança (ou a diária) que cada um provavelmente paga, casados pelo nome de quem pagou (o banco esconde o CPF). São só sugestões: para aceitar uma, use conciliar_pix com a chave (proposta + confirmação da pessoa); na tela, Financeiro › Visão geral › \"Pix para conciliar\". Num aviso \"Transação recebida\" do WhatsApp, ache o pix pelo pagador e pelo valor. Valores prontos do servidor.",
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
            chave: s.credit.key,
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

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const brDay = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "—");

/** Accepting a reconciliation suggestion by talking (WhatsApp or chat): proposal, then the person confirms. */
export const RECONCILIATION_WRITE_TOOLS: AiTool[] = [
  {
    name: "conciliar_pix",
    title: "Conciliar um pix recebido (registrar na diária ou dar baixa)",
    description:
      'Aceita uma sugestão de pix_para_conciliar (pegue a chave lá): registra o pix na diária da locação ou dá baixa na cobrança sugerida, com o valor e o dia do pix. opcao = número da opção (1 = a sugerida; as outras vêm em outras_opcoes). Ex.: alguém responde ao aviso "Transação recebida" com "pode dar baixa". O sistema não move dinheiro: só registra o que já caiu no banco. Não grava na hora: devolve uma prévia e só faz depois que a pessoa confirmar.',
    kind: "write",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        chave: { type: "string", description: "A chave do pix (de pix_para_conciliar)" },
        opcao: { type: "integer", description: "Qual opção (1 = a sugerida)" },
      },
      required: ["chave"],
    },
    async prepare(raw) {
      const input = raw as { chave?: unknown; opcao?: unknown };
      const key = typeof input.chave === "string" ? input.chave : "";
      const choice = typeof input.opcao === "number" && input.opcao >= 1 ? Math.floor(input.opcao) : 1;
      const view = await container.reconciliation.suggestions();
      const s = view.suggestions.find((x) => x.credit.key === key);
      if (!s) throw new ValidationError("Não achei esse pix entre os pix para conciliar (já foi registrado ou ignorado?). Veja pix_para_conciliar.");
      const t = s.targets[choice - 1];
      if (!t) throw new ValidationError(`Esse pix tem ${s.targets.length} opção(ões).`);
      const pix = `pix de ${brl(s.credit.amount)} de ${s.credit.payerName} em ${brDay(s.credit.date)}`;
      return t.kind === "receipt"
        ? {
            summary: `Registrar o ${pix} na diária da ${t.rentalCode} (${s.customer.name})`,
            details: { Cliente: s.customer.name, Locação: t.rentalCode, Pix: pix, Efeito: "Abate as diárias mais antigas em aberto." },
            payload: { kind: "receipt", rentalId: t.rentalId, amount: s.credit.amount, date: s.credit.date, payer: s.credit.payerName },
          }
        : {
            summary: `Dar baixa na cobrança ${t.label} (${brl(t.chargeAmount)}) de ${s.customer.name} com o ${pix}`,
            details: {
              Cliente: s.customer.name,
              Cobrança: `${t.label} · ${brl(t.chargeAmount)}${t.dueDate ? ` · vence ${brDay(t.dueDate)}` : ""}`,
              Pix: pix,
              ...(t.exact ? {} : { Atenção: "O valor do pix é diferente do da cobrança." }),
            },
            payload: { kind: "settle", paymentId: t.paymentId, amount: s.credit.amount, date: s.credit.date },
          };
    },
    async execute(payload, ctx) {
      const p = payload as
        | { kind: "receipt"; rentalId: string; amount: number; date: string; payer: string }
        | { kind: "settle"; paymentId: string; amount: number; date: string };
      if (p.kind === "receipt") {
        await container.rentReceipts.register({
          rentalId: p.rentalId,
          amount: p.amount,
          receivedAt: p.date,
          notes: `Pix de ${p.payer} (conciliado pelo Livrinho)`,
          createdByUserId: ctx.userId,
        });
        return { registrado: true, efeito: "pix registrado na diária" };
      }
      await container.billing.settleCharge(p.paymentId, { paidValue: p.amount, paidAt: p.date });
      return { baixa: true };
    },
  },
];
