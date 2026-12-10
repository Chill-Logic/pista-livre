import type { CompanyVars } from "../contracts/company-vars";
import { money, short } from "../contracts/variable-format";
import { formatCnpj } from "../shared/cnpj";
import type { Partner, PartnerContract, PartnerInstrumentKind } from "./partner.entity";
import { netFixedPayout } from "./partner-fixed-terms";

/** A motorcycle of the contract, as the document describes it. */
export interface PartnerContractVehicleDoc {
  brandModel: string;
  year: number;
  color: string | null;
  plate: string;
  chassis: string;
  renavam: string;
  acquisitionValue: number | null;
  offerRate: number | null;
  offerRatePeriod: string | null;
  offerWeekly?: number | null;
  offerMonthly?: number | null;
  joinedAt: string;
  /** The document is in the company's name (management allows it since 22/11). */
  titledToCompany?: boolean;
}

export interface PartnerContractDocVars {
  company: CompanyVars;
  partner: Partner;
  contract: PartnerContract;
  vehicles: PartnerContractVehicleDoc[];
  /** The contract's other documents (the text cites them). */
  instruments?: PartnerInstrumentKind[];
}

const esc = (v: string | number | null | undefined) =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const cpfMask = (d: string) => d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
const plateMask = (p: string) => (p.length === 7 ? `${p.slice(0, 3)}-${p.slice(3)}` : p);
const PERIOD: Record<string, string> = { DAILY: "por dia", WEEKLY: "por semana", MONTHLY: "por mês" };
const WEEKDAYS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];
const PAYER: Record<string, string> = { COMPANY: "a EMPRESA", PARTNER: "o PARCEIRO", RENTER: "o LOCATÁRIO" };
const COST: Record<string, string> = {
  maintenance: "Manutenção preventiva e corretiva",
  insurance: "Seguro",
  tracker: "Rastreador",
  taxes: "IPVA, licenciamento e taxas do veículo",
  fines: "Multas de trânsito",
};
/** "locação oferecida a R$ 450,00 por semana ou R$ 1.800,00 por mês" (whatever was offered). */
const offer = (v: PartnerContractVehicleDoc) => {
  const parts = [
    v.offerWeekly != null ? `${money(v.offerWeekly)} por semana` : null,
    v.offerMonthly != null ? `${money(v.offerMonthly)} por mês` : null,
  ].filter(Boolean);
  if (parts.length === 0 && v.offerRate != null && v.offerRatePeriod) {
    parts.push(`${money(v.offerRate)} ${PERIOD[v.offerRatePeriod] ?? ""}`.trim());
  }
  return parts.length ? `, locação oferecida a ${parts.join(" ou ")}` : "";
};
const percent = (v: number | null) => (v == null ? "" : `${String(v).replace(".", ",")}%`);

function partnerQualification(p: Partner): string {
  if (p.documentType === "CNPJ") {
    return `${esc(p.name)}${p.tradeName ? ` (${esc(p.tradeName)})` : ""}, pessoa jurídica de direito privado, inscrita no CNPJ sob o nº ${esc(formatCnpj(p.document))}, e-mail ${esc(p.email)}`;
  }
  return `${esc(p.name)}, inscrito(a) no CPF sob o nº ${esc(cpfMask(p.document))}, e-mail ${esc(p.email)}`;
}

function vehicleList(vehicles: PartnerContractVehicleDoc[], withValue: boolean, markCompanyTitle = false): string {
  if (vehicles.length === 0) return "<p>[Inclua os veículos do contrato antes de gerar o documento.]</p>";
  return `<ul>${vehicles
    .map(
      (v) =>
        `<li>${esc(v.brandModel)} ${v.year}${v.color ? `, cor ${esc(v.color)}` : ""}, placa ${esc(plateMask(v.plate))}, chassi ${esc(v.chassis)}, RENAVAM ${esc(v.renavam)}${withValue && v.acquisitionValue != null ? `, valor de aquisição ${money(v.acquisitionValue)}` : ""}${offer(v)}, no contrato desde ${short(v.joinedAt)}${markCompanyTitle && v.titledToCompany ? ", registrado em nome da ADMINISTRADORA" : ""}</li>`,
    )
    .join("")}</ul>`;
}

function term(c: PartnerContract): string {
  return c.endDate
    ? `de ${short(c.startDate)} a ${short(c.endDate)}`
    : `por prazo indeterminado a partir de ${short(c.startDate)}`;
}

/** How often the share is measured: the same rhythm as the payout. */
function settlement(c: PartnerContract): { every: string; period: string } {
  if (c.payoutFrequency === "WEEKLY") return { every: "semanalmente", period: "da semana" };
  if (c.payoutFrequency === "BIWEEKLY") return { every: "quinzenalmente", period: "da quinzena" };
  return { every: "mensalmente", period: "do mês" };
}

function payout(c: PartnerContract): string {
  if (c.payoutFrequency === "MONTHLY") {
    return c.payoutDay
      ? `mensalmente, até o dia ${c.payoutDay} de cada mês, referente ao mês anterior`
      : "mensalmente, em data combinada entre as partes, referente ao mês anterior";
  }
  const every = c.payoutFrequency === "WEEKLY" ? "semanalmente" : "quinzenalmente";
  const when = c.payoutWeekday != null ? `, às ${WEEKDAYS[c.payoutWeekday]}s` : "";
  const span = c.payoutFrequency === "WEEKLY" ? "à semana anterior" : "aos quinze dias anteriores";
  return `${every}${when}, referente ${span}`;
}

/** Who bears each vehicle cost, as agreed in the contract. */
function costsClause(c: PartnerContract, partnerRole: string): string {
  const fixed = c.payoutMode === "FIXED";
  const payoutClause = c.type === "INVESTMENT" ? "Terceira" : "Segunda";
  const who = (k: keyof PartnerContract["costs"]) => {
    // Fixed payout: maintenance follows the rule of the remuneration clause, and
    // the owner pays the taxes directly (not off the payout).
    if (fixed && k === "maintenance") return `${c.type === "INVESTMENT" ? "a EMPRESA" : "a ADMINISTRADORA"}${(c.maintenanceFeePercent ?? 0) > 0 || c.maintenanceMode === "COST_PLUS_FEE" ? `, com a participação do ${partnerRole} prevista na Cláusula ${payoutClause}` : ""}`;
    if (fixed && k === "taxes" && c.costs.taxes === "PARTNER") return `o ${partnerRole}, que os paga diretamente`;
    const text = (PAYER[c.costs[k]] ?? "").replace("o PARCEIRO", `o ${partnerRole}`);
    return c.type === "MANAGEMENT" ? text.replace("a EMPRESA", "a ADMINISTRADORA") : text;
  };
  const items = (Object.keys(COST) as (keyof PartnerContract["costs"])[])
    .map((k) => `<li>${COST[k]}: ${who(k)}</li>`)
    .join("");
  return `<p>As despesas dos veículos ficam a cargo de:</p><ul>${items}</ul>
<p>Despesa a cargo do ${partnerRole} paga pela ${c.type === "INVESTMENT" ? "EMPRESA" : "ADMINISTRADORA"} é descontada do repasse seguinte, com o comprovante no demonstrativo. Despesa a cargo do LOCATÁRIO é cobrada dele; enquanto não for recebida, não é descontada do ${partnerRole}.</p>`;
}

function investment({ company, partner, contract, vehicles, instruments }: PartnerContractDocVars): string {
  const assets = contract.contributionType !== "CASH";
  const hasTerm = instruments?.includes("CONTRIBUTION_TERM") ?? false;
  const base = contract.shareBase === "PROFIT" ? "do RESULTADO LÍQUIDO" : "da RECEITA EFETIVAMENTE RECEBIDA";
  return `<h1>${
    contract.payoutMode === "FIXED"
      ? "CONTRATO DE PARCERIA, ADMINISTRAÇÃO E EXPLORAÇÃO DE VEÍCULOS"
      : "CONTRATO DE INVESTIMENTO EM FROTA COM PARTICIPAÇÃO NOS RESULTADOS"
  }</h1>
<p><strong>EMPRESA:</strong> ${esc(company.legalName)}, pessoa jurídica de direito privado, inscrita no CNPJ sob o nº ${esc(company.cnpj)}, com sede à ${esc(company.address)}, CEP ${esc(company.zip)}, neste ato representada por ${esc(company.representative)}.</p>
<p><strong>PARCEIRO:</strong> ${partnerQualification(partner)}.</p>
<p>As partes têm, entre si, justo e acertado o presente contrato (código ${esc(contract.code)}), que se regerá pelas cláusulas seguintes.</p>
<h2>CLÁUSULA PRIMEIRA – DO OBJETO</h2>
<p>1.1. O PARCEIRO ${
    assets
      ? "aporta na operação de locação da EMPRESA os veículos abaixo, adquiridos com recursos próprios do PARCEIRO e registrados em nome da EMPRESA"
      : `aporta na operação de locação da EMPRESA o valor de ${money(contract.contributionAmount)}${contract.contributionDate ? `, transferido em ${short(contract.contributionDate)}` : ""}, destinado à aquisição dos veículos abaixo, registrados em nome da EMPRESA`
  }:</p>
${vehicleList(vehicles, assets)}
<p>1.2. Os veículos integram a frota da EMPRESA, que os opera em nome próprio (locação, cobrança, manutenção e relação com os locatários). Os locatários são clientes da EMPRESA.</p>
<p>1.3. A EMPRESA oferecerá a locação de cada veículo pelos valores indicados acima, em locação semanal ou mensal. Os valores são de referência e podem ser reajustados pela EMPRESA às condições de mercado, qualquer que seja a recorrência, mediante comunicação prévia ao PARCEIRO.</p>
<h2>CLÁUSULA SEGUNDA – DA GARANTIA</h2>
<p>2.1. Os veículos descritos na Cláusula Primeira constituem a garantia do PARCEIRO enquanto vigorar este contrato. A EMPRESA não os alienará nem os onerará sem a concordância expressa do PARCEIRO.</p>
${
  contract.payoutMode === "FIXED"
    ? `<h2>CLÁUSULA TERCEIRA – DO REPASSE AO PARCEIRO</h2>
${fixedPayoutClause(contract, { n: 3, company: "EMPRESA", partner: "PARCEIRO", costs: "Quarta" })}`
    : `<h2>CLÁUSULA TERCEIRA – DA PARTICIPAÇÃO NOS RESULTADOS</h2>
<p>3.1. O PARCEIRO terá direito a ${percent(contract.sharePercent)} ${base} com a locação dos veículos deste contrato, apurada ${settlement(contract).every} pela EMPRESA.</p>
${
  contract.shareBase === "PROFIT"
    ? "<p>3.2. Entende-se por resultado líquido a receita efetivamente recebida dos locatários, deduzidas as despesas dos veículos do contrato (manutenção, seguro, rastreamento, impostos e taxas do veículo, multas não ressarcidas e a parte que lhes couber nos custos fixos da operação).</p>"
    : `<p>3.2. Considera-se apenas o valor efetivamente pago pelos locatários; valores em atraso entram na apuração ${settlement(contract).period} em que forem recebidos. A caução dos locatários não integra a receita.</p>`
}
<p>3.3. O valor apurado será repassado ${payout(contract)}, por transferência para a conta do PARCEIRO, acompanhado do demonstrativo do período, que também fica disponível na área do parceiro.</p>`
}
<h2>CLÁUSULA QUARTA – DAS DESPESAS DOS VEÍCULOS</h2>
${costsClause(contract, "PARCEIRO")}
<h2>CLÁUSULA QUINTA – DAS OBRIGAÇÕES DA EMPRESA</h2>
<p>5.1. Manter os veículos em condições de uso e com a documentação regular, cuidar das despesas a seu cargo e prestar contas ao PARCEIRO de forma transparente.</p>
<p>5.2. Comunicar ao PARCEIRO multas e encargos lançados em seu nome sobre os veículos do contrato, cobrando-os de quem os deve conforme a Cláusula Quarta.</p>
<h2>CLÁUSULA SEXTA – DA VIGÊNCIA E DA RESCISÃO</h2>
<p>6.1. Este contrato vigora ${term(contract)}.</p>
<p>6.2. Qualquer das partes poderá rescindi-lo mediante aviso prévio por escrito de 30 (trinta) dias. Na rescisão, encerradas ou transferidas as locações em curso e feito o acerto final dos valores, a EMPRESA transferirá os veículos ao PARCEIRO${
    hasTerm
      ? ", nos termos do Termo de Reconhecimento de Aporte e Obrigação de Transferência dos Bens, que integra este contrato e é assinado junto com ele"
      : ", arcando com os custos da transferência"
  }.</p>
<h2>CLÁUSULA SÉTIMA – DO SINISTRO</h2>
<p>7.1. Em caso de sinistro com perda total ou roubo de veículo do contrato, a indenização do seguro será destinada ao PARCEIRO na proporção do valor do veículo, e o veículo deixará de integrar este contrato.</p>
<h2>CLÁUSULA OITAVA – DO FORO</h2>
<p>8.1. Fica eleito o foro da comarca de ${esc(company.city)} para dirimir quaisquer questões oriundas deste contrato.</p>
<p>${esc(company.city)}, ${short(new Date())}.</p>`;
}

/** Who is who in the fixed payout clause, and where it sits in the text. */
interface FixedPayoutRoles {
  /** Clause number (2 in the management text, 3 in the investment one). */
  n: number;
  company: string;
  partner: string;
  /** The clause with the vehicle costs ("Terceira", "Quarta"). */
  costs: string;
}

/**
 * The fixed payout (management, or an investment since 22/11): the partner
 * gets up to a fixed amount per vehicle per month, pro rata of the days it was
 * rented, minus the company's fee on it (%), the maintenance share and the
 * partner's costs; the rest of what the renters pay is the company's.
 */
function fixedPayoutClause(
  contract: PartnerContract,
  r: FixedPayoutRoles = { n: 2, company: "ADMINISTRADORA", partner: "PROPRIETÁRIO", costs: "Terceira" },
): string {
  const fee = contract.adminFeePercent ?? 0;
  const net = netFixedPayout(contract.fixedPayout ?? 0, fee);
  const pct = contract.maintenanceFeePercent ?? 0;
  const maintenance =
    contract.maintenanceMode === "COST_PLUS_FEE"
      ? `o valor do custo efetivamente pago pelas manutenções do veículo no período, acrescido de ${percent(pct)} a título de taxa de gestão da manutenção`
      : pct > 0
        ? `o valor equivalente a ${percent(pct)} do custo efetivamente pago pelas manutenções do veículo no período, arcando a ADMINISTRADORA com o restante`
        : null;
  const { n, company, partner } = r;
  const items = [
    `A ${company} repassará ao ${partner} até o valor fixo de ${money(contract.fixedPayout)} por mês por veículo, proporcional aos dias em que o veículo esteve locado e com o aluguel efetivamente recebido no período. Veículo parado, sem locatário ou com o locatário inadimplente, não gera repasse pelos dias correspondentes; o aluguel recebido depois entra no repasse do período em que for pago.`,
    fee > 0
      ? `Sobre o valor fixo incide a taxa de administração da ${company}, de ${percent(fee)}, resultando em repasse de até ${money(net)} por mês por veículo.`
      : null,
    `A ${company} realiza e paga as manutenções preventivas e corretivas dos veículos. ${maintenance ? `Do repasse será deduzido, a título de participação do ${partner} na manutenção, ${maintenance}, comprovado no demonstrativo por nota ou recibo.` : `O ${partner} não participa do custo das manutenções.`}`,
    `Do repasse serão deduzidas também as despesas a cargo do ${partner} previstas na Cláusula ${r.costs} que forem pagas pela ${company}, pelo valor efetivamente pago no período, inclusive o seguro, descontado integralmente ainda que o veículo tenha ficado parado.`,
    "Se as deduções superarem o repasse do período, nada será repassado e a diferença será abatida dos repasses seguintes.",
    `O valor pago pelos locatários que exceder o repasse constitui a remuneração da ${company} pela administração e locação dos veículos. O repasse não constitui rendimento mínimo garantido.`,
    `O repasse será feito ${payout(contract)}, com o demonstrativo do período, também disponível na área do parceiro.`,
  ].filter((t): t is string => t !== null);
  return items.map((t, i) => `<p>${n}.${i + 1}. ${t}</p>`).join("\n");
}

/** Management: whose name each vehicle's document is in (the partner's, the company's, or each one's). */
function managementTitle(vehicles: PartnerContractVehicleDoc[]): { intro: string; mixed: boolean; anyCompany: boolean } {
  const company = vehicles.filter((v) => v.titledToCompany).length;
  if (company === 0) return { intro: "de sua propriedade e registrados em seu nome", mixed: false, anyCompany: false };
  if (company === vehicles.length) {
    return { intro: "de sua propriedade e registrados em nome da ADMINISTRADORA", mixed: false, anyCompany: true };
  }
  return { intro: "de sua propriedade, registrados em seu nome ou em nome da ADMINISTRADORA, conforme indicado em cada um", mixed: true, anyCompany: true };
}

function management({ company, partner, contract, vehicles, instruments }: PartnerContractDocVars): string {
  const title = managementTitle(vehicles);
  const hasTerm = instruments?.includes("CONTRIBUTION_TERM") ?? false;
  const fee = [
    contract.adminFeePercent != null ? `${percent(contract.adminFeePercent)} da receita efetivamente recebida` : null,
    contract.adminFeeFixed != null ? `${money(contract.adminFeeFixed)} por mês por veículo` : null,
  ]
    .filter(Boolean)
    .join(" mais ");
  return `<h1>CONTRATO DE ADMINISTRAÇÃO DE VEÍCULOS</h1>
<p><strong>ADMINISTRADORA:</strong> ${esc(company.legalName)}, pessoa jurídica de direito privado, inscrita no CNPJ sob o nº ${esc(company.cnpj)}, com sede à ${esc(company.address)}, CEP ${esc(company.zip)}, neste ato representada por ${esc(company.representative)}.</p>
<p><strong>PROPRIETÁRIO:</strong> ${partnerQualification(partner)}.</p>
<p>As partes têm, entre si, justo e acertado o presente contrato (código ${esc(contract.code)}), que se regerá pelas cláusulas seguintes.</p>
<h2>CLÁUSULA PRIMEIRA – DO OBJETO</h2>
<p>1.1. O PROPRIETÁRIO entrega à ADMINISTRADORA, para administração e locação a terceiros, os veículos abaixo, ${title.intro}:</p>
${vehicleList(vehicles, false, title.mixed)}
<p>1.2. A ADMINISTRADORA fará a locação, a cobrança, a manutenção e a relação com os locatários, que são clientes da ADMINISTRADORA.</p>
<p>1.3. A ADMINISTRADORA oferecerá a locação de cada veículo pelos valores indicados acima, em locação semanal ou mensal. Os valores são de referência e podem ser reajustados pela ADMINISTRADORA às condições de mercado, qualquer que seja a recorrência, mediante comunicação prévia ao PROPRIETÁRIO.</p>
<h2>CLÁUSULA SEGUNDA – DA REMUNERAÇÃO</h2>
${contract.payoutMode === "FIXED" ? fixedPayoutClause(contract) : `<p>2.1. Pela administração, a ADMINISTRADORA fará jus a ${fee || "[taxa a definir]"}.</p>
<p>2.2. O valor recebido dos locatários, deduzidos a taxa de administração e as despesas dos veículos combinadas entre as partes, será repassado ao PROPRIETÁRIO ${payout(contract)}, com o demonstrativo do período, também disponível na área do parceiro.</p>`}
<h2>CLÁUSULA TERCEIRA – DAS DESPESAS E DAS OBRIGAÇÕES</h2>
${costsClause(contract, "PROPRIETÁRIO")}
<p>3.1. O PROPRIETÁRIO mantém a documentação dos veículos regular.</p>
<p>3.2. A ADMINISTRADORA zela pelos veículos, cuida das despesas a seu cargo e presta contas de forma transparente.</p>
<h2>CLÁUSULA QUARTA – DA VIGÊNCIA E DA RESCISÃO</h2>
<p>4.1. Este contrato vigora ${term(contract)}.</p>
<p>4.2. Qualquer das partes poderá rescindi-lo mediante aviso prévio por escrito de 30 (trinta) dias. Na rescisão, encerradas as locações em curso e feito o acerto final, a ADMINISTRADORA devolverá os veículos ao PROPRIETÁRIO${
    title.anyCompany ? ", transferindo para o nome dele os que estiverem registrados em nome da ADMINISTRADORA" : ""
  }${
    hasTerm
      ? ", nos termos do Termo de Reconhecimento de Aporte e Obrigação de Transferência dos Bens, que integra este contrato e é assinado junto com ele"
      : ""
  }.</p>
<h2>CLÁUSULA QUINTA – DO FORO</h2>
<p>5.1. Fica eleito o foro da comarca de ${esc(company.city)} para dirimir quaisquer questões oriundas deste contrato.</p>
<p>${esc(company.city)}, ${short(new Date())}.</p>`;
}

/**
 * The base text of a partner contract, merged with its data: a starting point
 * that the staff adjusts in the editor (with the AI) before generating the
 * PDF. Only h1/h2/p/ul/li/strong — what the editor and the AI edit.
 */
export function partnerContractBody(vars: PartnerContractDocVars): string {
  return vars.contract.type === "INVESTMENT" ? investment(vars) : management(vars);
}

/** The signature block: rebuilt by the server on every render, never edited. */
export function partnerContractSignatures({ company, partner, contract }: PartnerContractDocVars): string {
  const doc = partner.documentType === "CNPJ" ? `CNPJ ${formatCnpj(partner.document)}` : `CPF ${cpfMask(partner.document)}`;
  const role = contract.type === "INVESTMENT" ? "PARCEIRO" : "PROPRIETÁRIO";
  const companyRole = contract.type === "INVESTMENT" ? "EMPRESA" : "ADMINISTRADORA";
  return `<div class="signatures">
<p>_______________________________<br />${companyRole}: ${esc(company.legalName)}<br />Rep. por: ${esc(company.representative)}</p>
<p>_______________________________<br />${role}: ${esc(partner.name)}<br />${esc(doc)}</p>
</div>`;
}
