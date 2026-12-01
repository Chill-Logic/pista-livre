import { z } from "zod";
import { partnerContractSchema } from "@/core/partners/partner.dto";
import {
  PARTNER_CONTRACT_TYPES,
  PARTNER_COST_PAYERS,
  instrumentTitle,
  PARTNER_PAYOUT_FREQUENCIES,
  PARTNER_PAYOUT_MODES,
  PARTNER_SHARE_BASES,
  type PartnerCalculatorScenario,
  type PartnerContract,
} from "@/core/partners/partner.entity";
import { simulatePartnerContract } from "@/core/partners/partner-simulation";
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
import { contractDraftLink } from "./draft";

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const day = (iso: string) => iso.split("-").reverse().join("/");
const label = (map: Record<string, string>, key: string | null | undefined) => (key ? (map[key] ?? key) : null);
const PERIOD_LABEL: Record<string, string> = { DAILY: "por dia", WEEKLY: "por semana", MONTHLY: "por mês" };

const payer = z.enum(PARTNER_COST_PAYERS);

/** The terms a conversation can set (all optional in an adjustment). */
const termFields = {
  tipo: z.enum(PARTNER_CONTRACT_TYPES).optional(),
  aporte: z.enum(["ASSETS", "CASH"]).optional(),
  valor_do_aporte: z.number().min(0).optional(),
  data_do_aporte: z.string().optional(),
  base: z.enum(PARTNER_SHARE_BASES).optional(),
  percentual_do_parceiro: z.number().min(0).max(100).optional(),
  forma_de_repasse: z.enum(PARTNER_PAYOUT_MODES).optional(),
  taxa_percentual: z.number().min(0).max(100).optional(),
  taxa_fixa_por_veiculo: z.number().min(0).optional(),
  repasse_por_veiculo: z.number().min(0).optional(),
  taxa_de_manutencao_percentual: z.number().min(0).max(100).optional(),
  forma_da_manutencao: z.enum(["parte_do_custo", "custo_mais_taxa"]).optional(),
  recorrencia: z.enum(PARTNER_PAYOUT_FREQUENCIES).optional(),
  dia_do_mes: z.number().int().min(1).max(31).optional(),
  dia_da_semana: z.number().int().min(0).max(6).optional(),
  quem_paga: z
    .object({ manutencao: payer, seguro: payer, rastreador: payer, ipva: payer, multas: payer })
    .partial()
    .optional(),
  inicio: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Início em AAAA-MM-DD").optional(),
  fim: z.string().optional(),
  observacoes: z.string().max(4000).optional(),
};
const scenarioField = z
  .object({
    veiculos: z.number().int().min(0).max(1000).optional(),
    aluguel: z.number().min(0).optional(),
    cobrado: z.enum(["DAILY", "WEEKLY", "MONTHLY"]).optional(),
    ocupacao_percentual: z.number().min(0).max(100).optional(),
    manutencao_mes: z.number().min(0).optional(),
    seguro_mes: z.number().min(0).optional(),
    rastreador_mes: z.number().min(0).optional(),
    ipva_ano: z.number().min(0).optional(),
    multas_mes: z.number().min(0).optional(),
  })
  .optional();

type TermFields = z.infer<z.ZodObject<typeof termFields>>;
type ScenarioField = z.infer<typeof scenarioField>;

const prepareInput = z.object({
  parceiro_id: z.string().trim().min(1, "Informe o parceiro (busque com buscar_parceiros)"),
  ...termFields,
  tipo: z.enum(PARTNER_CONTRACT_TYPES),
  inicio: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Início em AAAA-MM-DD"),
  calculadora: scenarioField,
  origens: z.record(z.string()).optional(),
});

const adjustInput = z.object({
  contrato_id: z.string().trim().min(1, "Informe o contrato (contrato_id)"),
  ...termFields,
  calculadora: scenarioField,
  incluir_veiculos: z
    .array(
      z.object({
        placa: z.string().trim().min(1),
        semanal: z.number().positive().optional(),
        mensal: z.number().positive().optional(),
        aluguel_oferecido: z.number().positive().optional(),
        cobrado: z.enum(["DAILY", "WEEKLY", "MONTHLY"]).optional(),
        entrada: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      }),
    )
    .max(20)
    .optional(),
  refazer_texto: z.boolean().optional(),
  incluir_termo_de_aporte: z.boolean().optional(),
  incluir_termo: z.string().trim().min(1).max(120).optional(),
  remover_termo_de_aporte: z.boolean().optional(),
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
  taxa_fixa_por_veiculo: "adminFeeFixed",
  repasse_por_veiculo: "fixedPayout",
  taxa_de_manutencao_percentual: "maintenanceFeePercent",
  forma_da_manutencao: "maintenanceMode",
  recorrencia: "payoutFrequency",
  dia_do_mes: "payoutDay",
  dia_da_semana: "payoutWeekday",
  quem_paga: "costs",
  inicio: "startDate",
  fim: "endDate",
  observacoes: "notes",
  calculadora: "calculator",
};

/** The current terms of a contract, as the API takes them (the base of an adjustment). */
function termsOf(c: PartnerContract) {
  return {
    type: c.type,
    status: c.status,
    contributionType: c.contributionType,
    contributionAmount: c.contributionAmount,
    contributionDate: c.contributionDate,
    shareBase: c.shareBase,
    sharePercent: c.sharePercent,
    adminFeePercent: c.adminFeePercent,
    adminFeeFixed: c.adminFeeFixed,
    payoutMode: c.payoutMode,
    fixedPayout: c.fixedPayout,
    maintenanceFeePercent: c.maintenanceFeePercent,
    maintenanceMode: c.maintenanceMode,
    payoutFrequency: c.payoutFrequency,
    payoutDay: c.payoutDay,
    payoutWeekday: c.payoutWeekday,
    costs: { ...c.costs },
    startDate: c.startDate,
    endDate: c.endDate,
    notes: c.notes,
  };
}

/** What was said, over the base terms (only the fields said change). */
function applyTerms(base: ReturnType<typeof termsOf> | null, d: TermFields) {
  const q = d.quem_paga ?? {};
  const set = <T>(said: T | undefined, current: T) => (said === undefined ? current : said);
  const type = set(d.tipo, base?.type ?? "MANAGEMENT");
  // FIXED in both types since 22/11 (the investment in assets of the Italo deal).
  const mode = d.forma_de_repasse ?? (d.repasse_por_veiculo != null ? "FIXED" : (base?.payoutMode ?? "SHARE"));
  return {
    type,
    status: base?.status ?? "DRAFT",
    contributionType: set(d.aporte, base?.contributionType ?? undefined),
    contributionAmount: set(d.valor_do_aporte, base?.contributionAmount ?? undefined),
    contributionDate: set(d.data_do_aporte, base?.contributionDate ?? undefined),
    shareBase: set(d.base, base?.shareBase ?? undefined),
    sharePercent: set(d.percentual_do_parceiro, base?.sharePercent ?? undefined),
    adminFeePercent: set(d.taxa_percentual, base?.adminFeePercent ?? undefined),
    adminFeeFixed: set(d.taxa_fixa_por_veiculo, base?.adminFeeFixed ?? undefined),
    payoutMode: mode,
    fixedPayout: set(d.repasse_por_veiculo, base?.fixedPayout ?? undefined),
    maintenanceFeePercent: set(d.taxa_de_manutencao_percentual, base?.maintenanceFeePercent ?? undefined),
    maintenanceMode:
      d.forma_da_manutencao === "custo_mais_taxa"
        ? ("COST_PLUS_FEE" as const)
        : d.forma_da_manutencao === "parte_do_custo"
          ? ("COST_SHARE" as const)
          : (base?.maintenanceMode ?? undefined),
    payoutFrequency: set(d.recorrencia, base?.payoutFrequency ?? "MONTHLY"),
    payoutDay: set(d.dia_do_mes, base?.payoutDay ?? undefined),
    payoutWeekday: set(d.dia_da_semana, base?.payoutWeekday ?? undefined),
    costs: {
      maintenance: q.manutencao ?? base?.costs.maintenance,
      insurance: q.seguro ?? base?.costs.insurance,
      tracker: q.rastreador ?? base?.costs.tracker,
      taxes: q.ipva ?? base?.costs.taxes,
      fines: q.multas ?? base?.costs.fines,
    },
    startDate: set(d.inicio, base?.startDate ?? ""),
    endDate: set(d.fim, base?.endDate ?? undefined),
    notes: set(d.observacoes, base?.notes ?? undefined),
  };
}

/** The calculator's scenario after what was said (only the fields said change). */
function applyScenario(base: PartnerCalculatorScenario | null, s: ScenarioField): PartnerCalculatorScenario | null {
  if (!s) return base;
  const keep = <T>(said: T | undefined, current: T | null | undefined) => (said === undefined ? (current ?? null) : said);
  return {
    count: keep(s.veiculos, base?.count),
    rate: keep(s.aluguel, base?.rate),
    period: keep(s.cobrado, base?.period),
    occupancy: keep(s.ocupacao_percentual, base?.occupancy),
    costs: {
      maintenance: keep(s.manutencao_mes, base?.costs.maintenance),
      insurance: keep(s.seguro_mes, base?.costs.insurance),
      tracker: keep(s.rastreador_mes, base?.costs.tracker),
      taxes: keep(s.ipva_ano, base?.costs.taxes),
      fines: keep(s.multas_mes, base?.costs.fines),
    },
  };
}

/** "Quanto o parceiro recebe?" with the contract's terms and scenario (the server's math). */
function monthOf(c: PartnerContract) {
  const s = c.calculatorScenario;
  const vehicles =
    s?.rate != null
      ? [{ count: s.count ?? 1, rate: s.rate, ratePeriod: s.period ?? "WEEKLY" }]
      : c.vehicles
          .filter((v) => !v.leftAt && v.offerRate != null)
          .map((v) => ({ count: 1, rate: v.offerRate as number, ratePeriod: (v.offerRatePeriod ?? "WEEKLY") as "WEEKLY" }));
  if (vehicles.length === 0) return null;
  const sim = simulatePartnerContract({
    ...c,
    vehicles,
    occupancyPercent: s?.occupancy ?? 100,
    monthlyCosts: {
      maintenance: s?.costs.maintenance ?? 0,
      insurance: s?.costs.insurance ?? 0,
      tracker: s?.costs.tracker ?? 0,
      taxes: (s?.costs.taxes ?? 0) / 12,
      fines: s?.costs.fines ?? 0,
    },
  });
  return {
    aluguel_recebido: sim.revenue,
    taxa_da_empresa_sobre_o_repasse: sim.payoutFee || undefined,
    manutencao_descontada_do_proprietario: sim.maintenanceFee || undefined,
    proprietario_recebe: sim.partnerNet,
    saldo_para_o_proximo_repasse: sim.carryOver || undefined,
    fica_para_a_empresa: sim.companyNet,
    por_mes: true,
  };
}

function remunerationOf(c: Pick<PartnerContract, "type" | "sharePercent" | "shareBase" | "payoutMode" | "fixedPayout" | "maintenanceFeePercent" | "maintenanceMode" | "adminFeePercent" | "adminFeeFixed">) {
  if (c.payoutMode === "FIXED") {
    const pct = c.maintenanceFeePercent ?? 0;
    const fee = c.adminFeePercent ?? 0;
    const net = (c.fixedPayout ?? 0) * (1 - fee / 100);
    const feeText = fee ? ` menos ${fee}% da empresa (${brl(net)})` : "";
    const maintenance =
      c.maintenanceMode === "COST_PLUS_FEE"
        ? `, menos a manutenção do mês + ${pct}%`
        : pct
          ? `, menos ${pct}% do custo da manutenção do mês`
          : "";
    return `Repasse de até ${brl(c.fixedPayout ?? 0)} por veículo/mês${feeText}, proporcional aos dias alugados${maintenance}`;
  }
  if (c.type !== "MANAGEMENT") return `${c.sharePercent ?? "?"}% ${label(PARTNER_SHARE_BASE_LABELS, c.shareBase) ?? ""}`.trim();
  return [c.adminFeePercent != null ? `${c.adminFeePercent}% para a empresa` : null, c.adminFeeFixed != null ? `${brl(c.adminFeeFixed)} por veículo/mês` : null]
    .filter(Boolean)
    .join(" + ");
}

function scenarioText(s: PartnerCalculatorScenario | null) {
  if (!s) return null;
  return (
    [
      s.count != null ? `${s.count} veículo(s)` : null,
      s.rate != null ? `aluguel ${brl(s.rate)}${s.period ? ` ${PERIOD_LABEL[s.period]}` : ""}` : null,
      s.occupancy != null ? `ocupação ${s.occupancy}%` : null,
      s.costs.insurance != null ? `seguro ${brl(s.costs.insurance)}/mês` : null,
      s.costs.maintenance != null ? `manutenção ${brl(s.costs.maintenance)}/mês` : null,
    ]
      .filter(Boolean)
      .join(", ") || null
  );
}

const announce = (c: PartnerContract, via: string) =>
  container.eventBus.publish({ type: "partner_contract.updated", payload: { id: c.id, partnerId: c.partnerId, via } });

const TERMS_HELP =
  "tipo: INVESTMENT (veículos no nome da empresa, comprados pelo parceiro — aporte ASSETS — ou com o dinheiro dele — CASH; ao encerrar, os veículos vão para ele) ou MANAGEMENT (administração: veículos do parceiro, com o documento no nome dele ou da empresa). forma_de_repasse: no investimento, SHARE = o parceiro recebe % da receita ou do lucro (base + percentual_do_parceiro) e FIXED = repasse fixo por veículo (abaixo); na administração, SHARE = a empresa fica com uma taxa (taxa_percentual e/ou taxa_fixa_por_veiculo) e o proprietário recebe o resto. FIXED (nos dois tipos): taxa_percentual = a taxa da empresa SOBRE o repasse (\"1.000 por moto, 5% nosso\" = repasse_por_veiculo 1000 + taxa_percentual 5 → recebe até 950); o parceiro recebe ATÉ repasse_por_veiculo (R$ por veículo por mês, o teto) PROPORCIONAL aos dias em que o veículo ficou alugada, menos a parte dele na manutenção REAL do mês e as despesas que forem dele (quem_paga = PARTNER, ex.: seguro pelo valor total pago, mesmo com o veículo parado); IPVA/licenciamento com quem_paga PARTNER é pago direto pelo proprietário (não sai do repasse); deduções maiores que o repasse viram saldo abatido no repasse seguinte; o que o locatário paga acima do repasse fica com a empresa. A manutenção no FIXED: a empresa faz e paga a oficina, e forma_da_manutencao diz quanto o proprietário arca — parte_do_custo = taxa_de_manutencao_percentual % do custo (a empresa arca com o resto) | custo_mais_taxa = o custo inteiro + taxa_de_manutencao_percentual %; se não estiver claro qual, pergunte (\"10% da manutenção\" é ambíguo). Na calculadora, manutencao_mes é uma SIMULAÇÃO do gasto de oficina do mês (não é termo). \"Repasse fixo de 1k por veículo\" é FIXED com repasse_por_veiculo 1000. quem_paga: manutencao/seguro/rastreador/ipva/multas = COMPANY | PARTNER | RENTER (locatário só manutenção por mau uso e multas). calculadora: o cenário de \"Quanto o parceiro recebe?\" (veículos, aluguel e periodicidade cobrada do locatário, ocupação %, custos por veículo por mês; IPVA por ano).";

/**
 * A partner contract worked on by conversation, as a LIVING DRAFT (owner's
 * decision, 2026-11-13): creating it is confirmed once; after that the
 * assistant adjusts terms, calculator, vehicles and text directly, until a
 * person clicks "Enviar para revisão do parceiro" or "Enviar para assinatura".
 */
export const PARTNER_CONTRACT_WRITE_TOOLS: AiTool[] = [
  {
    name: "preparar_contrato_de_parceiro",
    title: "Preparar contrato de parceiro (rascunho)",
    description: [
      "Cria o contrato (RASCUNHO) de um parceiro a partir do que a pessoa disse ou colou (ex.: a conversa do WhatsApp com o combinado), com o cenário da calculadora \"Quanto o parceiro recebe?\". Preencha só o que foi dito — nunca invente. NÃO trave por dado opcional que faltou (ex.: o % de manutenção, o valor do seguro, os veículos): proponha com o que está claro, deixe o resto em branco e, na resposta, diga o que ficou faltando — a pessoa completa na tela ou no rascunho vivo. Só pergunte antes quando faltar o obrigatório (parceiro, tipo, início, e o repasse por veículo no repasse fixo).",
      TERMS_HELP,
      "Cláusulas que NÃO são campos (aviso prévio, transferência dos veículos, sinistro/seguro, rescisão por onerosidade, reavaliação periódica…): resuma em observacoes, uma por linha; depois de criado, escreva-as no texto do contrato (rascunho_id que volta) com inserir_trecho/substituir_trecho.",
      "Não grava na hora: a pessoa confirma (ou preenche na tela). Depois de criado, o contrato é um RASCUNHO VIVO: continue refinando com ajustar_contrato_de_parceiro e as ferramentas de texto, sem nova confirmação, até a pessoa enviar.",
    ].join(" "),
    kind: "write",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        parceiro_id: { type: "string", description: "Id do parceiro (buscar_parceiros)" },
        ...termsSchemaProperties(),
        calculadora: calculatorSchemaProperty(),
        origens: {
          type: "object",
          description: `De onde veio cada dado, para ensinar a pessoa quando ela preencher pela tela: chave = campo (${Object.keys(FORM_FIELD).join(", ")}), valor = a origem em poucas palavras ("da mensagem da Karina", "você disse no chat").`,
          additionalProperties: { type: "string" },
        },
      },
      required: ["parceiro_id", "tipo", "inicio"],
    },
    async prepare(raw) {
      const d = parse(prepareInput, raw);
      const partner = await prisma.partner.findUnique({ where: { id: d.parceiro_id }, select: { id: true, name: true } });
      if (!partner) throw new ValidationError("Parceiro não encontrado. Busque com buscar_parceiros.");
      const contract = partnerContractSchema.safeParse(applyTerms(null, d));
      if (!contract.success) throw new ValidationError(contract.error.issues.map((i) => i.message).join("; "));
      const c = contract.data;
      const scenario = applyScenario(null, d.calculadora);

      return {
        summary: `Criar o contrato (rascunho) de ${partner.name}: ${label(PARTNER_CONTRACT_TYPE_LABELS, c.type)} — ${remunerationOf(c)}`,
        details: {
          Parceiro: partner.name,
          Tipo: label(PARTNER_CONTRACT_TYPE_LABELS, c.type),
          Remuneração: remunerationOf(c),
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
          "Na calculadora": scenarioText(scenario),
          Observações: c.notes,
        },
        payload: { partnerId: partner.id, contract: c, scenario },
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
            maintenanceMode: c.maintenanceMode,
            payoutFrequency: c.payoutFrequency,
            payoutDay: c.payoutDay,
            payoutWeekday: c.payoutWeekday,
            costs: c.costs,
            startDate: c.startDate,
            endDate: c.endDate,
            notes: c.notes,
            calculator: scenario,
          },
          origins: Object.fromEntries(
            Object.entries(d.origens ?? {}).flatMap(([k, v]) => (FORM_FIELD[k] && v ? [[FORM_FIELD[k], v]] : [])),
          ),
        },
      };
    },
    async execute(raw, ctx) {
      const { partnerId, contract, scenario } = raw as {
        partnerId: string;
        contract: z.input<typeof partnerContractSchema>;
        scenario: PartnerCalculatorScenario | null;
      };
      const created = await container.partners.createContract(partnerId, contract);
      const withScenario = scenario ? await container.partners.setCalculatorScenario(created.id, scenario) : created;
      const draft = await container.contractDrafts.openForPartnerContract(created.id, { via: ctx.channel, userId: ctx.userId });
      announce(withScenario, ctx.channel);
      return {
        mensagem: `Rascunho ${created.code} criado. É um rascunho vivo: siga ajustando termos, calculadora e texto por aqui (ajustar_contrato_de_parceiro + ferramentas de texto com o rascunho_id), sem nova confirmação. Antes de enviar, inclua os veículos. Quem envia (revisão do parceiro ou assinatura) é a pessoa, na tela do contrato.`,
        contrato_id: created.id,
        codigo: created.code,
        rascunho_id: draft.id,
        link: contractDraftLink(draft),
        no_mes: monthOf(withScenario),
      };
    },
  },
  {
    name: "ajustar_contrato_de_parceiro",
    title: "Ajustar contrato de parceiro (rascunho vivo)",
    description: [
      "Ajusta um contrato de parceiro em RASCUNHO, direto (sem confirmação), enquanto nada foi enviado ao parceiro nem para assinatura: termos, cenário da calculadora, inclusão de veículos e, se pedido, refazer o texto a partir dos termos. Passe só o que muda. Sem nenhum campo, só devolve o estado atual (termos, calculadora, rascunho_id do texto e quanto o parceiro recebe no mês).",
      TERMS_HELP,
      "incluir_veiculos: veículos do contrato (placa, semanal e/ou mensal = o valor oferecido em cada recorrência — sem diária —, entrada AAAA-MM-DD — padrão: o início do contrato; veículo que já está no contrato é CORRIGIDO — entrada e valores); são obrigatórios antes de enviar. Os valores são de referência e o contrato diz que podem ser reajustados, qualquer que seja a recorrência.",
      "Quando mudar um termo, ajuste também a cláusula correspondente no texto (substituir_trecho com o rascunho_id), para texto e cadastro dizerem o mesmo; refazer_texto: true remonta o texto inteiro a partir dos termos (o anterior fica no histórico — perde ajustes feitos à mão).",
      "Documentos do contrato: no investimento ou na administração com os veículos no nome da empresa, incluir_termo_de_aporte: true acrescenta o TERMO DE RECONHECIMENTO DE APORTE E TRANSFERÊNCIA DOS BENS (o parceiro pagou os veículos registrados no nome da empresa e recebe os próprios veículos — não o dinheiro — no fim). Ele tem texto próprio (documentos[].rascunho_id, editado com as mesmas ferramentas de texto), vai junto na proposta e no MESMO envelope de assinatura; remover_termo_de_aporte: true tira.",
      "Enviar para revisão do parceiro ou para assinatura é sempre da pessoa, na tela do contrato.",
    ].join(" "),
    kind: "draft",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        contrato_id: { type: "string", description: "Id do contrato de parceiro" },
        ...termsSchemaProperties(),
        calculadora: calculatorSchemaProperty(),
        incluir_veiculos: {
          type: "array",
          items: {
            type: "object",
            properties: {
              placa: { type: "string" },
              semanal: { type: "number", description: "Valor oferecido na locação semanal (R$ por semana)" },
              mensal: { type: "number", description: "Valor oferecido na locação mensal (R$ por mês)" },
              aluguel_oferecido: { type: "number", description: "Legado: um valor só, com `cobrado` (prefira semanal/mensal)" },
              cobrado: { type: "string", enum: ["WEEKLY", "MONTHLY"], description: "Legado, com aluguel_oferecido" },
              entrada: { type: "string", description: "AAAA-MM-DD (padrão: início do contrato)" },
            },
            required: ["placa"],
          },
        },
        refazer_texto: { type: "boolean", description: "Remonta o texto a partir dos termos (o anterior fica no histórico)" },
        incluir_termo_de_aporte: { type: "boolean", description: "Investimento ou administração (veículos no nome da empresa): acrescenta o termo de reconhecimento de aporte e transferência dos bens (texto próprio, assinado junto)" },
        incluir_termo: { type: "string", description: "Nome de um termo livre (\"Outro termo\") a acrescentar ao contrato, ex.: \"Aditivo de reajuste\" — texto próprio, assinado junto; pode haver vários" },
        remover_termo_de_aporte: { type: "boolean", description: "Tira o termo de aporte do contrato" },
      },
      required: ["contrato_id"],
    },
    async run(raw, ctx) {
      const d = parse(adjustInput, raw);
      const id = d.contrato_id;
      let contract = await container.partners.getContract(id);
      const said = Object.keys(termFields).some((k) => (d as Record<string, unknown>)[k] !== undefined);
      const changesSomething =
        said ||
        d.calculadora ||
        d.incluir_veiculos?.length ||
        d.refazer_texto ||
        d.incluir_termo_de_aporte ||
        d.incluir_termo ||
        d.remover_termo_de_aporte;
      if (changesSomething) await container.partnerProposals.assertWorkable(id);

      if (said) contract = await container.partners.updateContract(id, applyTerms(termsOf(contract), d));
      if (d.calculadora) {
        contract = await container.partners.setCalculatorScenario(id, applyScenario(contract.calculatorScenario, d.calculadora));
      }
      const added: string[] = [];
      for (const v of d.incluir_veiculos ?? []) {
        const plate = v.placa.toUpperCase().replace(/[^A-Z0-9]/g, "");
        const vehicle = await prisma.vehicle.findFirst({ where: { plate }, select: { id: true, plate: true } });
        if (!vehicle) throw new ValidationError(`Veículo ${v.placa} não encontrado (busque com buscar_veiculos).`);
        // Already in THIS contract: correct it (entry date, offered values) instead
        // of failing with "já está em outro contrato" (30/11, the Italo entry dates).
        const link = contract.vehicles.find((l) => l.vehicleId === vehicle.id && !l.leftAt);
        if (link) {
          const legacy = v.aluguel_oferecido != null;
          await container.partners.updateVehicle(id, link.id, {
            acquisitionValue: link.acquisitionValue,
            offerWeekly: legacy ? null : (v.semanal ?? link.offerWeekly),
            offerMonthly: legacy ? null : (v.mensal ?? link.offerMonthly),
            offerRate: legacy ? v.aluguel_oferecido : null,
            offerRatePeriod: legacy ? (v.cobrado ?? null) : null,
            joinedAt: v.entrada ?? link.joinedAt,
            leftAt: link.leftAt,
          });
          added.push(vehicle.plate);
          continue;
        }
        await container.partners.addVehicle(id, {
          vehicleId: vehicle.id,
          offerWeekly: v.semanal ?? null,
          offerMonthly: v.mensal ?? null,
          offerRate: v.aluguel_oferecido ?? null,
          offerRatePeriod: v.cobrado ?? null,
          joinedAt: v.entrada ?? contract.startDate,
        });
        added.push(vehicle.plate);
      }
      if (added.length) contract = await container.partners.getContract(id);
      if (d.incluir_termo_de_aporte) await container.partnerProposals.addInstrument(id, "CONTRIBUTION_TERM");
      if (d.incluir_termo) await container.partnerProposals.addInstrument(id, "CUSTOM", d.incluir_termo);
      if (d.remover_termo_de_aporte) {
        const term = (await container.partners.listInstruments(id)).find((i) => i.kind === "CONTRIBUTION_TERM");
        if (term) await container.partnerProposals.removeInstrument(id, term.id);
      }
      const documents = await Promise.all(
        (await container.partners.listInstruments(id)).map(async (i) => ({
          documento: instrumentTitle(i),
          rascunho_id: (await container.contractDrafts.openForPartnerInstrument(i.id, { via: ctx.channel, userId: ctx.userId })).id,
        })),
      );

      let draft = await container.contractDrafts.openForPartnerContract(id, { via: ctx.channel, userId: ctx.userId });
      if (d.refazer_texto) draft = await container.contractDrafts.reset(draft.id, draft.version, { via: ctx.channel, userId: ctx.userId });
      if (changesSomething) announce(contract, ctx.channel);

      const locked = await container.partnerProposals.assertWorkable(id).then(
        () => null,
        (e: unknown) => (e instanceof Error ? e.message : "travado"),
      );
      return {
        contrato_id: contract.id,
        codigo: contract.code,
        situacao: contract.status === "DRAFT" ? "Rascunho" : contract.status,
        pode_ajustar: locked === null,
        motivo_travado: locked ?? undefined,
        remuneracao: remunerationOf(contract),
        quem_paga: Object.fromEntries(
          Object.entries(contract.costs).map(([k, v]) => [label(PARTNER_COST_LABELS, k), label(PARTNER_COST_PAYER_LABELS, v)]),
        ),
        repasse: label(PARTNER_PAYOUT_FREQUENCY_LABELS, contract.payoutFrequency),
        inicio: contract.startDate,
        veiculos: contract.vehicles.filter((v) => !v.leftAt).length,
        motos_incluidas_agora: added.length ? added : undefined,
        calculadora: scenarioText(contract.calculatorScenario),
        no_mes: monthOf(contract),
        rascunho_id: draft.id,
        documentos: documents.length ? documents : undefined,
        texto_refeito: d.refazer_texto || undefined,
        lembrete: said && !d.refazer_texto ? "Termo mudou: ajuste a cláusula correspondente no texto (substituir_trecho com o rascunho_id)." : undefined,
        link: contractDraftLink(draft),
      };
    },
  },
];

/** JSON schema of the terms (shared by preparar and ajustar). */
function termsSchemaProperties() {
  return {
    tipo: { type: "string", enum: [...PARTNER_CONTRACT_TYPES] },
    aporte: { type: "string", enum: ["ASSETS", "CASH"], description: "Investimento: veículos (ASSETS) ou dinheiro (CASH)" },
    valor_do_aporte: { type: "number" },
    data_do_aporte: { type: "string", description: "AAAA-MM-DD" },
    base: { type: "string", enum: [...PARTNER_SHARE_BASES], description: "Investimento: % sobre a receita (REVENUE) ou o lucro (PROFIT)" },
    percentual_do_parceiro: { type: "number" },
    forma_de_repasse: { type: "string", enum: [...PARTNER_PAYOUT_MODES], description: "SHARE (investimento: % da receita/lucro; administração: taxa da empresa) ou FIXED (repasse fixo por veículo, nos dois tipos)" },
    taxa_percentual: { type: "number", description: "SHARE na administração: % da receita que fica com a empresa. FIXED: % do repasse que fica com a empresa (taxa de administração)" },
    taxa_fixa_por_veiculo: { type: "number", description: "SHARE: R$ por veículo por mês que fica com a empresa" },
    repasse_por_veiculo: { type: "number", description: "FIXED: R$ por veículo por mês para o proprietário" },
    taxa_de_manutencao_percentual: { type: "number", description: "FIXED: o X% da regra da manutenção (ver forma_da_manutencao)" },
    forma_da_manutencao: {
      type: "string",
      enum: ["parte_do_custo", "custo_mais_taxa"],
      description: "FIXED: parte_do_custo = o proprietário arca com X% do custo real da manutenção do mês; custo_mais_taxa = o custo inteiro + X%",
    },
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
  };
}

function calculatorSchemaProperty() {
  return {
    type: "object",
    description: "Cenário de \"Quanto o parceiro recebe?\" (só o que foi dito)",
    properties: {
      veiculos: { type: "integer" },
      aluguel: { type: "number", description: "Quanto o locatário paga por período" },
      cobrado: { type: "string", enum: ["DAILY", "WEEKLY", "MONTHLY"] },
      ocupacao_percentual: { type: "number" },
      manutencao_mes: { type: "number" },
      seguro_mes: { type: "number" },
      rastreador_mes: { type: "number" },
      ipva_ano: { type: "number" },
      multas_mes: { type: "number" },
    },
  };
}
