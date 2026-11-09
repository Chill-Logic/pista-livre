import type { CompanyVars } from "../contracts/company-vars";
import { money, short } from "../contracts/variable-format";
import { formatCnpj } from "../shared/cnpj";
import type { Partner, PartnerContract } from "./partner.entity";

/** A motorcycle of the contract, as the document describes it. */
export interface PartnerContractVehicleDoc {
  brandModel: string;
  year: number;
  color: string | null;
  plate: string;
  chassis: string;
  renavam: string;
  acquisitionValue: number | null;
  joinedAt: string;
}

export interface PartnerContractDocVars {
  company: CompanyVars;
  partner: Partner;
  contract: PartnerContract;
  vehicles: PartnerContractVehicleDoc[];
}

const esc = (v: string | number | null | undefined) =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const cpfMask = (d: string) => d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
const plateMask = (p: string) => (p.length === 7 ? `${p.slice(0, 3)}-${p.slice(3)}` : p);
const percent = (v: number | null) => (v == null ? "" : `${String(v).replace(".", ",")}%`);

function partnerQualification(p: Partner): string {
  if (p.documentType === "CNPJ") {
    return `${esc(p.name)}${p.tradeName ? ` (${esc(p.tradeName)})` : ""}, pessoa jurídica de direito privado, inscrita no CNPJ sob o nº ${esc(formatCnpj(p.document))}, e-mail ${esc(p.email)}`;
  }
  return `${esc(p.name)}, inscrito(a) no CPF sob o nº ${esc(cpfMask(p.document))}, e-mail ${esc(p.email)}`;
}

function vehicleList(vehicles: PartnerContractVehicleDoc[], withValue: boolean): string {
  if (vehicles.length === 0) return "<p>[Inclua os veículos do contrato antes de gerar o documento.]</p>";
  return `<ul>${vehicles
    .map(
      (v) =>
        `<li>${esc(v.brandModel)} ${v.year}${v.color ? `, cor ${esc(v.color)}` : ""}, placa ${esc(plateMask(v.plate))}, chassi ${esc(v.chassis)}, RENAVAM ${esc(v.renavam)}${withValue && v.acquisitionValue != null ? `, valor de aquisição ${money(v.acquisitionValue)}` : ""}, no contrato desde ${short(v.joinedAt)}</li>`,
    )
    .join("")}</ul>`;
}

function term(c: PartnerContract): string {
  return c.endDate
    ? `de ${short(c.startDate)} a ${short(c.endDate)}`
    : `por prazo indeterminado a partir de ${short(c.startDate)}`;
}

function payout(c: PartnerContract): string {
  return c.payoutDay
    ? `até o dia ${c.payoutDay} de cada mês, referente ao mês anterior`
    : "mensalmente, em data combinada entre as partes, referente ao mês anterior";
}

function investment({ company, partner, contract, vehicles }: PartnerContractDocVars): string {
  const assets = contract.contributionType !== "CASH";
  const base = contract.shareBase === "PROFIT" ? "do RESULTADO LÍQUIDO" : "da RECEITA EFETIVAMENTE RECEBIDA";
  return `<h1>CONTRATO DE INVESTIMENTO EM FROTA COM PARTICIPAÇÃO NOS RESULTADOS</h1>
<p><strong>EMPRESA:</strong> ${esc(company.legalName)}, pessoa jurídica de direito privado, inscrita no CNPJ sob o nº ${esc(company.cnpj)}, com sede à ${esc(company.address)}, CEP ${esc(company.zip)}, neste ato representada por ${esc(company.representative)}.</p>
<p><strong>INVESTIDOR:</strong> ${partnerQualification(partner)}.</p>
<p>As partes têm, entre si, justo e acertado o presente contrato (código ${esc(contract.code)}), que se regerá pelas cláusulas seguintes.</p>
<h2>CLÁUSULA PRIMEIRA – DO OBJETO</h2>
<p>1.1. O INVESTIDOR ${
    assets
      ? "aporta na operação de locação da EMPRESA os veículos abaixo, adquiridos com recursos próprios do INVESTIDOR e registrados em nome da EMPRESA"
      : `aporta na operação de locação da EMPRESA o valor de ${money(contract.contributionAmount)}${contract.contributionDate ? `, transferido em ${short(contract.contributionDate)}` : ""}, destinado à aquisição dos veículos abaixo, registrados em nome da EMPRESA`
  }:</p>
${vehicleList(vehicles, assets)}
<p>1.2. Os veículos integram a frota da EMPRESA, que os opera em nome próprio (locação, cobrança, manutenção e relação com os locatários). Os locatários são clientes da EMPRESA.</p>
<h2>CLÁUSULA SEGUNDA – DA GARANTIA</h2>
<p>2.1. Os veículos descritos na Cláusula Primeira constituem a garantia do INVESTIDOR enquanto vigorar este contrato. A EMPRESA não os alienará nem os onerará sem a concordância expressa do INVESTIDOR.</p>
<h2>CLÁUSULA TERCEIRA – DA PARTICIPAÇÃO NOS RESULTADOS</h2>
<p>3.1. O INVESTIDOR terá direito a ${percent(contract.sharePercent)} ${base} com a locação dos veículos deste contrato, apurada mensalmente pela EMPRESA.</p>
${
  contract.shareBase === "PROFIT"
    ? "<p>3.2. Entende-se por resultado líquido a receita efetivamente recebida dos locatários, deduzidas as despesas dos veículos do contrato (manutenção, seguro, rastreamento, impostos e taxas do veículo, multas não ressarcidas e a parte que lhes couber nos custos fixos da operação).</p>"
    : "<p>3.2. Considera-se apenas o valor efetivamente pago pelos locatários; valores em atraso entram na apuração do mês em que forem recebidos. A caução dos locatários não integra a receita.</p>"
}
<p>3.3. O valor apurado será repassado ${payout(contract)}, por transferência para a conta do INVESTIDOR, acompanhado do demonstrativo do período, que também fica disponível na área do parceiro.</p>
<h2>CLÁUSULA QUARTA – DAS OBRIGAÇÕES DA EMPRESA</h2>
<p>4.1. Manter os veículos em condições de uso, com manutenção preventiva e corretiva, seguro e documentação regular, e prestar contas ao INVESTIDOR de forma transparente.</p>
<p>4.2. Responder por multas, tributos e encargos lançados em seu nome, sem prejuízo de reavê-los dos locatários.</p>
<h2>CLÁUSULA QUINTA – DA VIGÊNCIA E DA RESCISÃO</h2>
<p>5.1. Este contrato vigora ${term(contract)}.</p>
<p>5.2. Qualquer das partes poderá rescindi-lo mediante aviso prévio por escrito de 30 (trinta) dias. Na rescisão, encerradas ou transferidas as locações em curso e feito o acerto final dos valores, a EMPRESA transferirá os veículos ao INVESTIDOR, arcando com os custos da transferência.</p>
<h2>CLÁUSULA SEXTA – DO SINISTRO</h2>
<p>6.1. Em caso de sinistro com perda total ou roubo de veículo do contrato, a indenização do seguro será destinada ao INVESTIDOR na proporção do valor do veículo, e o veículo deixará de integrar este contrato.</p>
<h2>CLÁUSULA SÉTIMA – DO FORO</h2>
<p>7.1. Fica eleito o foro da comarca de ${esc(company.city)} para dirimir quaisquer questões oriundas deste contrato.</p>
<p>${esc(company.city)}, ${short(new Date())}.</p>`;
}

function management({ company, partner, contract, vehicles }: PartnerContractDocVars): string {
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
<p>1.1. O PROPRIETÁRIO entrega à ADMINISTRADORA, para administração e locação a terceiros, os veículos abaixo, de sua propriedade e registrados em seu nome:</p>
${vehicleList(vehicles, false)}
<p>1.2. A ADMINISTRADORA fará a locação, a cobrança, a manutenção e a relação com os locatários, que são clientes da ADMINISTRADORA.</p>
<h2>CLÁUSULA SEGUNDA – DA REMUNERAÇÃO</h2>
<p>2.1. Pela administração, a ADMINISTRADORA fará jus a ${fee || "[taxa a definir]"}.</p>
<p>2.2. O valor recebido dos locatários, deduzidos a taxa de administração e as despesas dos veículos combinadas entre as partes, será repassado ao PROPRIETÁRIO ${payout(contract)}, com o demonstrativo do período, também disponível na área do parceiro.</p>
<h2>CLÁUSULA TERCEIRA – DAS OBRIGAÇÕES</h2>
<p>3.1. O PROPRIETÁRIO mantém a documentação dos veículos regular e arca com os tributos e encargos de propriedade, salvo acordo em contrário.</p>
<p>3.2. A ADMINISTRADORA zela pelos veículos, mantém a manutenção em dia e presta contas de forma transparente.</p>
<h2>CLÁUSULA QUARTA – DA VIGÊNCIA E DA RESCISÃO</h2>
<p>4.1. Este contrato vigora ${term(contract)}.</p>
<p>4.2. Qualquer das partes poderá rescindi-lo mediante aviso prévio por escrito de 30 (trinta) dias. Na rescisão, encerradas as locações em curso e feito o acerto final, a ADMINISTRADORA devolverá os veículos ao PROPRIETÁRIO.</p>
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
  const role = contract.type === "INVESTMENT" ? "INVESTIDOR" : "PROPRIETÁRIO";
  const companyRole = contract.type === "INVESTMENT" ? "EMPRESA" : "ADMINISTRADORA";
  return `<div class="signatures">
<p>_______________________________<br />${companyRole}: ${esc(company.legalName)}<br />Rep. por: ${esc(company.representative)}</p>
<p>_______________________________<br />${role}: ${esc(partner.name)}<br />${esc(doc)}</p>
</div>`;
}
