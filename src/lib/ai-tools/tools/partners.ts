import { z } from "zod";
import { matchesSearch } from "@/core/shared/search";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { instrumentTitle } from "@/core/partners/partner.entity";
import { prisma } from "@/infra/db/prisma";
import { env } from "@/infra/config/env";
import { calendarPartsInBrasilia } from "@/core/shared/date";
import { loadPartnerPayout } from "@/infra/partners/partner-payout-source";
import { partnerPayoutDto } from "@/lib/partner-payout-dto";
import { accountView, parseMonthParam } from "@/lib/partner-statement/account-view";
import { loadPartnerAccount, registerPartnerPayout } from "@/infra/partners/partner-account-source";
import { monthLabelOf } from "@/core/partners/partner-payout";
import {
  PARTNER_COST_LABELS,
  PARTNER_COST_PAYER_LABELS,
  PARTNER_PAYOUT_FREQUENCY_LABELS,
  RATE_PERIOD_LABELS,
  WEEKDAY_LABELS,
  PARTNER_CONTRACT_STATUS_LABELS,
  PARTNER_CONTRACT_TYPE_LABELS,
  PARTNER_CONTRIBUTION_TYPE_LABELS,
  PARTNER_SHARE_BASE_LABELS,
} from "@/lib/labels";
import { type AiTool, LIST_LIMIT, label, parse, searchText } from "../shared";

const byId = z.object({ id: z.string().trim().min(1).max(60) });

async function plates(ids: string[]) {
  const rows = await prisma.vehicle.findMany({
    where: { id: { in: ids } },
    select: { id: true, plate: true, year: true, model: { select: { name: true, brand: { select: { name: true } } } } },
  });
  return new Map(rows.map((v) => [v.id, `${v.model.brand.name} ${v.model.name} ${v.year} · ${v.plate}`]));
}

/**
 * Parceiros (investidores e proprietários) e os contratos deles — sensível
 * (percentuais, aportes, documento): nasce desligado; o admin liga. Nunca o
 * documento (CPF/CNPJ) nem a chave pix. Nada move dinheiro.
 */
export const PARTNER_TOOLS: AiTool[] = [
  {
    name: "buscar_parceiros",
    title: "Buscar parceiros",
    description:
      "Lista parceiros (investidores e proprietários de veículos geridos pela empresa) pelo nome, nome fantasia ou e-mail: tipo de pessoa, ativo, quantos contratos e veículos. Depois use ver_parceiro.",
    kind: "read",
    channels: ["chat", "mcp"],
    defaultOff: true,
    inputSchema: { type: "object", properties: { busca: { type: "string", description: "Nome, nome fantasia ou e-mail" } } },
    async run(input) {
      const { busca } = parse(searchText, input);
      const [partners, contracts] = await Promise.all([container.partners.list(), container.partners.listContracts()]);
      const found = partners.filter((p) => matchesSearch(busca, p.name, p.tradeName, p.email));
      return {
        encontrados: found.length,
        parceiros: found.slice(0, LIST_LIMIT).map((p) => {
          const own = contracts.filter((c) => c.partnerId === p.id);
          return {
            id: p.id,
            nome: p.name,
            nome_fantasia: p.tradeName,
            pessoa: p.documentType === "CNPJ" ? "Empresa" : "Pessoa",
            email: p.email,
            ativo: p.active,
            contratos: own.length,
            veiculos_em_contrato_ativo: own
              .filter((c) => c.status === "ACTIVE")
              .reduce((n, c) => n + c.vehicles.filter((v) => !v.leftAt).length, 0),
          };
        }),
      };
    },
  },
  {
    name: "ver_parceiro",
    title: "Ver parceiro",
    description: "Detalhe de um parceiro pelo id: contato, acesso à área do parceiro e os contratos (código, tipo, situação, veículos). Para os termos de um contrato, use ver_contrato_de_parceiro.",
    kind: "read",
    channels: ["chat", "mcp"],
    defaultOff: true,
    inputSchema: { type: "object", properties: { id: { type: "string", description: "Id do parceiro" } }, required: ["id"] },
    async run(input) {
      const { id } = parse(byId, input);
      const partner = await container.partners.getById(id).catch(() => null);
      if (!partner) throw new ValidationError("Parceiro não encontrado. Busque com buscar_parceiros.");
      const contracts = await container.partners.listContracts(id);
      return {
        id: partner.id,
        nome: partner.name,
        nome_fantasia: partner.tradeName,
        pessoa: partner.documentType === "CNPJ" ? "Empresa" : "Pessoa",
        email: partner.email,
        telefone: partner.phone,
        ativo: partner.active,
        tem_acesso: partner.hasAccess,
        ultimo_acesso: partner.lastSeenAt,
        contratos: contracts.map((c) => ({
          id: c.id,
          codigo: c.code,
          tipo: label(PARTNER_CONTRACT_TYPE_LABELS, c.type),
          situacao: label(PARTNER_CONTRACT_STATUS_LABELS, c.status),
          veiculos: c.vehicles.filter((v) => !v.leftAt).length,
          inicio: c.startDate,
          fim: c.endDate,
        })),
      };
    },
  },
  {
    name: "ver_contrato_de_parceiro",
    title: "Ver contrato de parceiro",
    description:
      "Termos de um contrato de parceiro pelo id ou código (PAR-…): tipo (investimento ou administração), aporte, base e percentual do parceiro, taxa da empresa, repasse (recorrência e dia; sempre feito por fora), quem paga cada despesa (manutenção, seguro, rastreador, IPVA, multas), vigência, situação, os veículos (com valor de aquisição, valor e recorrência da locação oferecida e período no contrato), se já tem PDF gerado e os `documentos` (o contrato e os termos, como o termo de aporte) com o rascunho_id do texto de cada um, para ler com ler_documento.",
    kind: "read",
    channels: ["chat", "mcp"],
    defaultOff: true,
    inputSchema: { type: "object", properties: { id: { type: "string", description: "Id ou código (PAR-…)" } }, required: ["id"] },
    async run(input) {
      const { id } = parse(byId, input);
      const all = await container.partners.listContracts();
      const c = all.find((x) => x.id === id || x.code === id.toUpperCase());
      if (!c) throw new ValidationError("Contrato de parceiro não encontrado.");
      const [partner, names, contractDraft, instruments] = await Promise.all([
        container.partners.getById(c.partnerId),
        plates(c.vehicles.map((v) => v.vehicleId)),
        container.contractDrafts.findForPartnerContract(c.id),
        container.partners.listInstruments(c.id),
      ]);
      // The texts of the deal: the contract and each term (null = not opened yet).
      const documentos = [
        { titulo: "Contrato", rascunho_id: contractDraft?.id ?? null },
        ...(await Promise.all(
          instruments.map(async (instrument) => ({
            titulo: instrumentTitle(instrument),
            rascunho_id: (await container.contractDrafts.findForPartnerInstrument(instrument.id))?.id ?? null,
          })),
        )),
      ];
      return {
        id: c.id,
        codigo: c.code,
        parceiro: { id: partner.id, nome: partner.name },
        tipo: label(PARTNER_CONTRACT_TYPE_LABELS, c.type),
        situacao: label(PARTNER_CONTRACT_STATUS_LABELS, c.status),
        aporte: c.contributionType
          ? { tipo: label(PARTNER_CONTRIBUTION_TYPE_LABELS, c.contributionType), valor: c.contributionAmount, data: c.contributionDate }
          : null,
        parte_do_parceiro: c.shareBase ? { base: label(PARTNER_SHARE_BASE_LABELS, c.shareBase), percentual: c.sharePercent } : null,
        taxa_da_empresa: c.adminFeePercent != null || c.adminFeeFixed != null ? { percentual: c.adminFeePercent, fixa_por_moto: c.adminFeeFixed } : null,
        repasse_fixo:
          c.payoutMode === "FIXED"
            ? {
                por_moto_por_mes: c.fixedPayout,
                taxa_da_empresa_sobre_o_repasse_percentual: c.adminFeePercent,
                proporcional_aos_dias_alugados: true,
                taxa_de_manutencao_percentual: c.maintenanceFeePercent,
                forma_da_manutencao:
                  c.maintenanceMode === "COST_PLUS_FEE" ? "custo + taxa (o proprietário paga a manutenção do mês + X%)" : "parte do custo (o proprietário paga X% da manutenção do mês)",
              }
            : null,
        repasse: {
          recorrencia: label(PARTNER_PAYOUT_FREQUENCY_LABELS, c.payoutFrequency),
          dia_do_mes: c.payoutDay,
          dia_da_semana: c.payoutWeekday != null ? (WEEKDAY_LABELS[c.payoutWeekday] ?? null) : null,
        },
        quem_paga: Object.fromEntries(
          Object.entries(c.costs).map(([cost, who]) => [label(PARTNER_COST_LABELS, cost), label(PARTNER_COST_PAYER_LABELS, who)]),
        ),
        inicio: c.startDate,
        fim: c.endDate,
        observacoes: c.notes,
        veiculos: c.vehicles.map((v) => ({
          veiculo: names.get(v.vehicleId) ?? v.vehicleId,
          valor_de_aquisicao: v.acquisitionValue,
          locacao_oferecida_semanal: v.offerWeekly ?? undefined,
          locacao_oferecida_mensal: v.offerMonthly ?? undefined,
          locacao_oferecida: v.offerRate != null ? { valor: v.offerRate, recorrencia: label(RATE_PERIOD_LABELS, v.offerRatePeriod) } : null,
          entrou_em: v.joinedAt,
          saiu_em: v.leftAt,
        })),
        pdf_gerado_em: c.documentGeneratedAt,
        documentos,
      };
    },
  },
  {
    name: "calcular_repasse",
    title: "Calcular repasse do parceiro",
    description:
      "Use para \"quanto o Italo recebe em novembro?\", \"calcula o repasse do mês\", \"quantos dias pagos tiveram os veículos do parceiro\", \"de que dia a que dia\". Repasse de UM mês do calendário de um contrato de parceiro (id ou código PAR-…), em qualquer situação (rascunho = simulação com os dados reais), feito pelo servidor com as regras do contrato: por veículo, as locações, os dias pagos do mês e os `periodos` de cada locação (\"Pagos: 14/11 a 27/11 (14 dias)\" — use-os para dizer de que dia a que dia) (valor fixo: o teto do mês é proporcional aos dias alugados e o repasse é o aluguel recebido entre um dia de repasse e o seguinte, até o teto; o que faltar passa para o mês seguinte como falta de meses anteriores), o aluguel recebido, o valor, a taxa da empresa, a manutenção descontada, o saldo vindo de meses anteriores e o total. Devolve também `resumo` (texto pronto para mandar ao parceiro) e os avisos. Não some nem recalcule: repasse os números. ano/mes padrão: o mês atual. O repasse em si é sempre feito por fora. Mande o link da tela.",
    kind: "read",
    channels: ["chat", "mcp"],
    defaultOff: true,
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Id ou código (PAR-…) do contrato" },
        ano: { type: "integer", description: "Ano (ex.: 2026)" },
        mes: { type: "integer", description: "Mês, de 1 a 12" },
      },
      required: ["id"],
    },
    async run(input) {
      const { id, ano, mes } = parse(
        byId.extend({ ano: z.number().int().min(2020).max(2100).optional(), mes: z.number().int().min(1).max(12).optional() }),
        input,
      );
      const all = await container.partners.listContracts();
      const c = all.find((x) => x.id === id || x.code === id.toUpperCase());
      if (!c) throw new ValidationError("Contrato de parceiro não encontrado.");
      const now = calendarPartsInBrasilia();
      const year = ano ?? now.year;
      const month = mes ?? now.month;
      const [partner, s] = await Promise.all([container.partners.getById(c.partnerId), loadPartnerPayout(c, year, month)]);
      const dto = partnerPayoutDto(s, { code: c.code, partnerName: partner.name });
      return {
        contrato: c.code,
        parceiro: partner.name,
        mes: dto.monthLabel,
        parcial: dto.partial,
        simulacao_rascunho: dto.draft,
        regra: dto.rule,
        veiculos: dto.vehicles.map((v) => ({
          veiculo: `${v.label} · ${v.plate}`,
          dias_no_contrato: v.contractDays,
          dias_pagos: v.paidDays,
          dias_de_meses_anteriores_pagos_agora: v.latePaidDays,
          dias_em_aberto: v.unpaidDays,
          aluguel_recebido: v.received,
          valor: v.gross,
          taxa_da_empresa: v.fee,
          manutencao_do_mes: v.maintenanceCost,
          manutencao_descontada: v.maintenanceShare,
          liquido: v.net,
          locacoes: v.rentals.map((r) => ({
            locacao: r.code,
            cliente: r.customerName,
            dias_pagos: r.paidDays,
            dias_de_meses_anteriores_pagos_agora: r.latePaidDays,
            dias_pagos_depois: r.paidLaterDays,
            dias_em_aberto: r.unpaidDays,
            dias_abonados_ou_sem_cobranca: r.waivedDays,
            dias_so_com_desconto: r.discountDays,
            dias_ainda_nao_vencidos: r.upcomingDays,
            periodos: r.periods.map((p) => p.text),
            aluguel_recebido: r.received,
          })),
        })),
        totais: {
          dias_pagos: dto.totals.paidDays,
          dias_de_meses_anteriores_pagos_agora: dto.totals.latePaidDays,
          aluguel_recebido: dto.totals.received,
          valor: dto.totals.gross,
          taxa_da_empresa: dto.totals.fee,
          manutencao_descontada: dto.totals.maintenanceShare,
          saldo_de_meses_anteriores: dto.totals.carryIn,
          repasse_do_mes: dto.totals.payout,
          fica_para_o_proximo_mes: dto.totals.carryOut,
        },
        avisos: dto.warnings,
        resumo: dto.summaryText,
        link: `${env.SPA_GESTAO_URL.replace(/\/$/, "")}/gestao/parceiros/contratos/${c.id}/repasse?mes=${year}-${String(month).padStart(2, "0")}`,
      };
    },
  },
  {
    name: "conta_do_parceiro",
    title: "Conta do parceiro (repasses em aberto e pagos)",
    description:
      "Use para \"quanto devemos ao Italo?\", \"o repasse de novembro já foi pago?\", \"quais repasses estão em aberto?\". A conta corrente de um contrato de parceiro (id ou código PAR-…): cada mês desde o início com a situação (Repasse em aberto, Pago em parte, Pago, Sem repasse, Mês em andamento), o valor do repasse, o pago, o que falta, o vencimento (dia do repasse do mês seguinte) e se venceu; os repasses pagos registrados (dia, valor, a que meses foram); e os totais (a repassar, pago, saldo em aberto, crédito). Mês pago fica FECHADO: o valor não muda, e uma correção posterior entra como ajuste no mês seguinte. Para o detalhe de um mês, use calcular_repasse. Não some nem recalcule: repasse os números. Mande o link da tela.",
    kind: "read",
    channels: ["chat", "mcp"],
    defaultOff: true,
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", description: "Id ou código (PAR-…) do contrato" } },
      required: ["id"],
    },
    async run(input) {
      const { id } = parse(byId, input);
      const all = await container.partners.listContracts();
      const c = all.find((x) => x.id === id || x.code === id.toUpperCase());
      if (!c) throw new ValidationError("Contrato de parceiro não encontrado.");
      const [partner, view] = await Promise.all([container.partners.getById(c.partnerId), accountView(c)]);
      return {
        contrato: c.code,
        parceiro: partner.name,
        dia_do_repasse: c.payoutDay,
        totais: {
          a_repassar_meses_encerrados: view.totals.payout,
          pago: view.totals.paid,
          saldo_em_aberto: view.totals.balance,
          credito: view.totals.credit,
          meses_em_aberto: view.totals.openMonths,
          meses_vencidos: view.totals.overdueMonths,
        },
        meses: view.months.map((m) => ({
          mes: m.label,
          situacao: m.statusLabel,
          repasse: m.payout,
          parcial_ate_hoje: m.runningPayout,
          pago: m.paid,
          falta: m.missing,
          vencimento: m.dueDate,
          vencido: m.overdue,
          fechado: m.closed,
        })),
        repasses_pagos: view.payments.map((p) => ({
          dia: p.paidAt,
          valor: p.amount,
          referente_a: p.referenceLabel,
          abateu: p.allocations.map((a) => `${a.monthLabel}: ${a.amount}`),
          credito: p.credit,
          observacao: p.notes,
          comprovantes: p.documents.length,
        })),
        link: `${env.SPA_GESTAO_URL.replace(/\/$/, "")}/gestao/parceiros/contratos/${c.id}/repasse`,
      };
    },
  },
  {
    name: "registrar_repasse_pago",
    title: "Registrar repasse pago ao parceiro",
    description:
      "Registra um repasse que JÁ FOI PAGO por fora ao parceiro (o sistema nunca paga nada): contrato (id ou PAR-…), mês de referência (AAAA-MM, mês já terminado), valor e dia do pagamento. Abate os meses em aberto do mais antigo para o mais novo e FECHA os meses terminados até o de referência (os valores deles não mudam mais). Veja antes conta_do_parceiro. O comprovante a equipe anexa na tela. Não grava na hora: devolve uma prévia, e a ação só acontece depois que a pessoa confirmar.",
    kind: "write",
    channels: ["chat", "mcp"],
    defaultOff: true,
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Id ou código (PAR-…) do contrato" },
        mes: { type: "string", description: "Mês de referência, AAAA-MM (ex.: 2026-11)" },
        valor: { type: "number", description: "Valor pago, em reais" },
        dia: { type: "string", description: "Dia do pagamento, AAAA-MM-DD" },
        observacao: { type: "string", description: "Ex.: pix para a chave do parceiro" },
      },
      required: ["id", "mes", "valor", "dia"],
    },
    async prepare(raw) {
      const data = parse(
        byId.extend({
          mes: z.string(),
          valor: z.number().positive(),
          dia: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          observacao: z.string().max(500).optional(),
        }),
        raw,
      );
      const ref = parseMonthParam(data.mes)!;
      const all = await container.partners.listContracts();
      const c = all.find((x) => x.id === data.id || x.code === data.id.toUpperCase());
      if (!c) throw new ValidationError("Contrato de parceiro não encontrado.");
      const [partner, account] = await Promise.all([container.partners.getById(c.partnerId), loadPartnerAccount(c)]);
      const refIdx = ref.year * 12 + ref.month - 1;
      const closing = account.months.filter((m) => !m.closed && m.status !== "RUNNING" && m.year * 12 + m.month - 1 <= refIdx);
      const money = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
      return {
        summary: `Registrar repasse de ${money(data.valor)} pago a ${partner.name} em ${data.dia.split("-").reverse().join("/")} (${monthLabelOf(ref.year, ref.month)})`,
        details: {
          Contrato: c.code,
          Parceiro: partner.name,
          "Referente a": monthLabelOf(ref.year, ref.month),
          Valor: money(data.valor),
          "Saldo em aberto antes": money(account.totals.balance),
          "Meses que fecham": closing.length ? closing.map((m) => `${m.monthLabel} (${money(m.payout)})`).join(", ") : "nenhum (já fechados)",
          Observação: data.observacao || "—",
        },
        payload: { contractId: c.id, ...ref, amount: data.valor, paidAt: data.dia, notes: data.observacao ?? null },
      };
    },
    async execute(payload, ctx) {
      const p = payload as { contractId: string; year: number; month: number; amount: number; paidAt: string; notes: string | null };
      const contract = await container.partners.getContract(p.contractId);
      const result = await registerPartnerPayout(contract, p, ctx.userId ?? null);
      return { ok: true, id: result.id, meses_fechados: result.closedMonths.map((m) => monthLabelOf(m.year, m.month)) };
    },
  },
];
