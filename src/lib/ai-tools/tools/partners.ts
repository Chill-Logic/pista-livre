import { z } from "zod";
import { matchesSearch } from "@/core/shared/search";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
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
      "Termos de um contrato de parceiro pelo id ou código (PAR-…): tipo (investimento ou administração), aporte, base e percentual do parceiro, taxa da empresa, repasse (recorrência e dia; sempre feito por fora), quem paga cada despesa (manutenção, seguro, rastreador, IPVA, multas), vigência, situação, os veículos (com valor de aquisição, valor e recorrência da locação oferecida e período no contrato) e se já tem PDF gerado.",
    kind: "read",
    channels: ["chat", "mcp"],
    defaultOff: true,
    inputSchema: { type: "object", properties: { id: { type: "string", description: "Id ou código (PAR-…)" } }, required: ["id"] },
    async run(input) {
      const { id } = parse(byId, input);
      const all = await container.partners.listContracts();
      const c = all.find((x) => x.id === id || x.code === id.toUpperCase());
      if (!c) throw new ValidationError("Contrato de parceiro não encontrado.");
      const [partner, names] = await Promise.all([
        container.partners.getById(c.partnerId),
        plates(c.vehicles.map((v) => v.vehicleId)),
      ]);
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
      };
    },
  },
];
