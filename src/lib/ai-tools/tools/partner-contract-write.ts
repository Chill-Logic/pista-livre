import { z } from "zod";
import { partnerContractSchema } from "@/core/partners/partner.dto";
import {
  PARTNER_CONTRACT_TYPES,
  PARTNER_COST_PAYERS,
  PARTNER_PAYOUT_FREQUENCIES,
  PARTNER_PAYOUT_MODES,
  PARTNER_SHARE_BASES,
} from "@/core/partners/partner.entity";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import {
  PARTNER_CONTRACT_TYPE_LABELS,
  PARTNER_COST_LABELS,
  PARTNER_COST_PAYER_LABELS,
  PARTNER_PAYOUT_FREQUENCY_LABELS,
  PARTNER_SHARE_BASE_LABELS,
  WEEKDAY_LABELS,
} from "@/lib/labels";
import { type AiTool, parse } from "../shared";

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const day = (iso: string) => iso.split("-").reverse().join("/");
const label = (map: Record<string, string>, key: string | null | undefined) => (key ? (map[key] ?? key) : null);

const payer = z.enum(PARTNER_COST_PAYERS);
const input = z.object({
  parceiro_id: z.string().trim().min(1, "Informe o parceiro (busque com buscar_parceiros)"),
  tipo: z.enum(PARTNER_CONTRACT_TYPES),
  // Investment
  aporte: z.enum(["ASSETS", "CASH"]).optional(),
  valor_do_aporte: z.number().min(0).optional(),
  data_do_aporte: z.string().optional(),
  base: z.enum(PARTNER_SHARE_BASES).optional(),
  percentual_do_parceiro: z.number().min(0).max(100).optional(),
  // Management
  forma_de_repasse: z.enum(PARTNER_PAYOUT_MODES).optional(),
  taxa_percentual: z.number().min(0).max(100).optional(),
  taxa_fixa_por_moto: z.number().min(0).optional(),
  repasse_por_moto: z.number().min(0).optional(),
  taxa_de_manutencao_percentual: z.number().min(0).max(100).optional(),
  // Both
  recorrencia: z.enum(PARTNER_PAYOUT_FREQUENCIES).optional(),
  dia_do_mes: z.number().int().min(1).max(31).optional(),
  dia_da_semana: z.number().int().min(0).max(6).optional(),
  quem_paga: z
    .object({ manutencao: payer, seguro: payer, rastreador: payer, ipva: payer, multas: payer })
    .partial()
    .optional(),
  inicio: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Início em AAAA-MM-DD"),
  fim: z.string().optional(),
  observacoes: z.string().max(4000).optional(),
  calculadora: z
    .object({
      motos: z.number().int().min(0).max(1000).optional(),
      aluguel: z.number().min(0).optional(),
      cobrado: z.enum(["DAILY", "WEEKLY", "MONTHLY"]).optional(),
      ocupacao_percentual: z.number().min(0).max(100).optional(),
      manutencao_mes: z.number().min(0).optional(),
      seguro_mes: z.number().min(0).optional(),
      rastreador_mes: z.number().min(0).optional(),
      ipva_ano: z.number().min(0).optional(),
      multas_mes: z.number().min(0).optional(),
    })
    .optional(),
  origens: z.record(z.string()).optional(),
});

/** Tool field → the form's field (to show where each value came from on screen). */
const FORM_FIELD: Record<string, string> = {
  tipo: "type",
  aporte: "contributionType",
  valor_do_aporte: "contributionAmount",
  data_do_aporte: "contributionDate",
  base: "shareBase",
  percentual_do_parceiro: "sharePercent",
  forma_de_repasse: "payoutMode",
  taxa_percentual: "adminFeePercent",
  taxa_fixa_por_moto: "adminFeeFixed",
  repasse_por_moto: "fixedPayout",
  taxa_de_manutencao_percentual: "maintenanceFeePercent",
  recorrencia: "payoutFrequency",
  dia_do_mes: "payoutDay",
  dia_da_semana: "payoutWeekday",
  quem_paga: "costs",
  inicio: "startDate",
  fim: "endDate",
  observacoes: "notes",
  calculadora: "calculator",
};

/**
 * A partner contract (draft) from what the person said or pasted (a WhatsApp
 * thread with the deal, say): the terms that are fields, the calculator's
 * scenario (how many motorcycles, rent, occupancy, costs) and, in the notes,
 * what isn't a field — the clauses go to the contract text afterwards. The
 * form fills on screen ("Preencher na tela") or the draft is created here.
 */
export const PARTNER_CONTRACT_WRITE_TOOLS: AiTool[] = [
  {
    name: "preparar_contrato_de_parceiro",
    title: "Preparar contrato de parceiro (rascunho)",
    description: [
      "Monta o contrato (RASCUNHO) de um parceiro a partir do que a pessoa disse ou colou (ex.: a conversa do WhatsApp com o combinado) e os números da calculadora \"Quanto o parceiro recebe?\". Preencha só o que foi dito — nunca invente; o que não estiver claro, pergunte antes.",
      "tipo: INVESTMENT (veículos no nome da empresa, parceiro recebe % da receita ou do lucro) ou MANAGEMENT (administração: veículos no nome do parceiro).",
      "Na administração, forma_de_repasse: SHARE = a empresa fica com uma taxa (taxa_percentual e/ou taxa_fixa_por_moto) e o proprietário recebe o resto; FIXED = o proprietário recebe repasse_por_moto (R$ por moto por mês), PROPORCIONAL aos dias em que a moto ficou alugada (moto parada recebe proporcional), menos a taxa_de_manutencao_percentual (% do repasse) e as despesas que forem dele (quem_paga = PARTNER, ex.: seguro pelo valor pago); o que o locatário paga acima do repasse fica com a empresa. \"Repasse fixo de 1k por moto\" é FIXED com repasse_por_moto 1000.",
      "quem_paga: manutencao/seguro/rastreador/ipva/multas = COMPANY | PARTNER | RENTER (locatário só manutenção por mau uso e multas). \"A manutenção é com a gente\" = manutencao COMPANY (com a taxa de manutenção descontada do repasse, se houver); \"o parceiro paga IPVA e licenciamento\" = ipva PARTNER.",
      "calculadora: o cenário para a conta da tela (motos, aluguel e periodicidade cobrada do locatário, ocupação %, custos por moto: manutenção/seguro/rastreador/multas por mês e IPVA por ano). Use valores ditos; seguro \"o valor total que pagamos\" vai em seguro_mes se a pessoa disser quanto.",
      "Cláusulas que NÃO são campos (aviso prévio, transferência das motos na rescisão, sinistro/seguro, rescisão por onerosidade, reavaliação a cada 3 meses…): resuma em observacoes, uma por linha, e diga à pessoa que entram no TEXTO do contrato — depois de criar o rascunho, em Contrato › gerar documento (editor com IA).",
      "Não grava na hora: devolve uma prévia; a pessoa confere, pode preencher na tela (a calculadora acompanha) e só então o rascunho é criado.",
    ].join(" "),
    kind: "write",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        parceiro_id: { type: "string", description: "Id do parceiro (buscar_parceiros)" },
        tipo: { type: "string", enum: [...PARTNER_CONTRACT_TYPES] },
        aporte: { type: "string", enum: ["ASSETS", "CASH"], description: "Investimento: motos (ASSETS) ou dinheiro (CASH)" },
        valor_do_aporte: { type: "number" },
        data_do_aporte: { type: "string", description: "AAAA-MM-DD" },
        base: { type: "string", enum: [...PARTNER_SHARE_BASES], description: "Investimento: % sobre a receita (REVENUE) ou o lucro (PROFIT)" },
        percentual_do_parceiro: { type: "number" },
        forma_de_repasse: { type: "string", enum: [...PARTNER_PAYOUT_MODES], description: "Administração: SHARE (taxa da empresa) ou FIXED (repasse fixo por moto)" },
        taxa_percentual: { type: "number", description: "SHARE: % da receita que fica com a empresa" },
        taxa_fixa_por_moto: { type: "number", description: "SHARE: R$ por moto por mês que fica com a empresa" },
        repasse_por_moto: { type: "number", description: "FIXED: R$ por moto por mês para o proprietário" },
        taxa_de_manutencao_percentual: { type: "number", description: "FIXED: % do repasse descontado para manutenção" },
        recorrencia: { type: "string", enum: [...PARTNER_PAYOUT_FREQUENCIES] },
        dia_do_mes: { type: "integer", description: "Mensal: dia do repasse" },
        dia_da_semana: { type: "integer", description: "Semanal/quinzenal: 0=domingo … 6=sábado" },
        quem_paga: {
          type: "object",
          properties: Object.fromEntries(
            ["manutencao", "seguro", "rastreador", "ipva", "multas"].map((k) => [k, { type: "string", enum: [...PARTNER_COST_PAYERS] }]),
          ),
        },
        inicio: { type: "string", description: "AAAA-MM-DD" },
        fim: { type: "string", description: "AAAA-MM-DD (opcional)" },
        observacoes: { type: "string", description: "O que não é campo (cláusulas combinadas), uma por linha" },
        calculadora: {
          type: "object",
          properties: {
            motos: { type: "integer" },
            aluguel: { type: "number", description: "Quanto o locatário paga por período" },
            cobrado: { type: "string", enum: ["DAILY", "WEEKLY", "MONTHLY"] },
            ocupacao_percentual: { type: "number" },
            manutencao_mes: { type: "number" },
            seguro_mes: { type: "number" },
            rastreador_mes: { type: "number" },
            ipva_ano: { type: "number" },
            multas_mes: { type: "number" },
          },
        },
        origens: {
          type: "object",
          description: `De onde veio cada dado, para ensinar a pessoa quando ela preencher pela tela: chave = campo (${Object.keys(FORM_FIELD).join(", ")}), valor = a origem em poucas palavras ("da mensagem da Karina", "você disse no chat").`,
          additionalProperties: { type: "string" },
        },
      },
      required: ["parceiro_id", "tipo", "inicio"],
    },
    async prepare(raw) {
      const d = parse(input, raw);
      const partner = await prisma.partner.findUnique({ where: { id: d.parceiro_id }, select: { id: true, name: true } });
      if (!partner) throw new ValidationError("Parceiro não encontrado. Busque com buscar_parceiros.");
      const management = d.tipo === "MANAGEMENT";
      const mode = management ? (d.forma_de_repasse ?? (d.repasse_por_moto != null ? "FIXED" : "SHARE")) : "SHARE";
      const q = d.quem_paga ?? {};
      const contract = partnerContractSchema.safeParse({
        type: d.tipo,
        status: "DRAFT",
        contributionType: d.aporte,
        contributionAmount: d.valor_do_aporte,
        contributionDate: d.data_do_aporte,
        shareBase: d.base,
        sharePercent: d.percentual_do_parceiro,
        adminFeePercent: d.taxa_percentual,
        adminFeeFixed: d.taxa_fixa_por_moto,
        payoutMode: mode,
        fixedPayout: d.repasse_por_moto,
        maintenanceFeePercent: d.taxa_de_manutencao_percentual,
        payoutFrequency: d.recorrencia ?? "MONTHLY",
        payoutDay: d.dia_do_mes,
        payoutWeekday: d.dia_da_semana,
        costs: { maintenance: q.manutencao, insurance: q.seguro, tracker: q.rastreador, taxes: q.ipva, fines: q.multas },
        startDate: d.inicio,
        endDate: d.fim,
        notes: d.observacoes,
      });
      if (!contract.success) throw new ValidationError(contract.error.issues.map((i) => i.message).join("; "));
      const c = contract.data;

      const remuneration = !management
        ? `${c.sharePercent}% ${label(PARTNER_SHARE_BASE_LABELS, c.shareBase) ?? ""}`.trim()
        : c.payoutMode === "FIXED"
          ? `Repasse fixo de ${brl(c.fixedPayout ?? 0)} por moto/mês, proporcional aos dias alugados${c.maintenanceFeePercent ? `, menos ${c.maintenanceFeePercent}% de manutenção` : ""}`
          : [c.adminFeePercent != null ? `${c.adminFeePercent}% para a empresa` : null, c.adminFeeFixed != null ? `${brl(c.adminFeeFixed)} por moto/mês` : null]
              .filter(Boolean)
              .join(" + ");
      const calc = d.calculadora;
      const scenario = calc
        ? [
            calc.motos != null ? `${calc.motos} moto(s)` : null,
            calc.aluguel != null ? `aluguel ${brl(calc.aluguel)}${calc.cobrado ? ` ${label({ DAILY: "por dia", WEEKLY: "por semana", MONTHLY: "por mês" }, calc.cobrado)}` : ""}` : null,
            calc.ocupacao_percentual != null ? `ocupação ${calc.ocupacao_percentual}%` : null,
            calc.seguro_mes != null ? `seguro ${brl(calc.seguro_mes)}/mês` : null,
            calc.manutencao_mes != null ? `manutenção ${brl(calc.manutencao_mes)}/mês` : null,
          ]
            .filter(Boolean)
            .join(", ")
        : null;

      return {
        summary: `Criar o contrato (rascunho) de ${partner.name}: ${label(PARTNER_CONTRACT_TYPE_LABELS, c.type)} — ${remuneration}`,
        details: {
          Parceiro: partner.name,
          Tipo: label(PARTNER_CONTRACT_TYPE_LABELS, c.type),
          Remuneração: remuneration,
          Repasse: [
            label(PARTNER_PAYOUT_FREQUENCY_LABELS, c.payoutFrequency),
            c.payoutDay ? `dia ${c.payoutDay}` : null,
            c.payoutWeekday != null ? WEEKDAY_LABELS[c.payoutWeekday] : null,
          ]
            .filter(Boolean)
            .join(", "),
          "Quem paga": Object.entries(c.costs)
            .map(([k, v]) => `${label(PARTNER_COST_LABELS, k)}: ${label(PARTNER_COST_PAYER_LABELS, v)}`)
            .join("; "),
          Início: day(c.startDate),
          Fim: c.endDate ? day(c.endDate) : null,
          "Na calculadora": scenario,
          Observações: c.notes,
        },
        payload: { partnerId: partner.id, contract: c },
        form: {
          kind: "partnerContract",
          values: {
            partnerId: partner.id,
            type: c.type,
            contributionType: c.contributionType,
            contributionAmount: c.contributionAmount,
            contributionDate: c.contributionDate,
            shareBase: c.shareBase,
            sharePercent: c.sharePercent,
            payoutMode: c.payoutMode,
            adminFeePercent: c.adminFeePercent,
            adminFeeFixed: c.adminFeeFixed,
            fixedPayout: c.fixedPayout,
            maintenanceFeePercent: c.maintenanceFeePercent,
            payoutFrequency: c.payoutFrequency,
            payoutDay: c.payoutDay,
            payoutWeekday: c.payoutWeekday,
            costs: c.costs,
            startDate: c.startDate,
            endDate: c.endDate,
            notes: c.notes,
            calculator: calc
              ? {
                  count: calc.motos ?? null,
                  rate: calc.aluguel ?? null,
                  period: calc.cobrado ?? null,
                  occupancy: calc.ocupacao_percentual ?? null,
                  costs: {
                    maintenance: calc.manutencao_mes ?? null,
                    insurance: calc.seguro_mes ?? null,
                    tracker: calc.rastreador_mes ?? null,
                    taxes: calc.ipva_ano ?? null,
                    fines: calc.multas_mes ?? null,
                  },
                }
              : null,
          },
          origins: Object.fromEntries(
            Object.entries(d.origens ?? {}).flatMap(([k, v]) => (FORM_FIELD[k] && v ? [[FORM_FIELD[k], v]] : [])),
          ),
        },
      };
    },
    async execute(raw) {
      const { partnerId, contract } = raw as { partnerId: string; contract: z.input<typeof partnerContractSchema> };
      const created = await container.partners.createContract(partnerId, contract);
      return {
        mensagem: `Rascunho ${created.code} criado. Próximos passos: incluir as motos no contrato e montar o texto (cláusulas) em Contrato › gerar documento.`,
        contrato_id: created.id,
        codigo: created.code,
      };
    },
  },
];
