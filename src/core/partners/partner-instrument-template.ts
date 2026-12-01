import { money, short } from "../contracts/variable-format";
import { formatCnpj } from "../shared/cnpj";
import { instrumentTitle, type PartnerContractInstrument } from "./partner.entity";
import type { PartnerContractDocVars, PartnerContractVehicleDoc } from "./partner-contract-template";

const esc = (v: string | number | null | undefined) =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
const cpfMask = (d: string) => d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
const plateMask = (p: string) => (p.length === 7 ? `${p.slice(0, 3)}-${p.slice(3)}` : p);

function partnerQualification(vars: PartnerContractDocVars): string {
  const p = vars.partner;
  if (p.documentType === "CNPJ") {
    return `${esc(p.name)}${p.tradeName ? ` (${esc(p.tradeName)})` : ""}, pessoa jurídica de direito privado, inscrita no CNPJ sob o nº ${esc(formatCnpj(p.document))}, e-mail ${esc(p.email)}`;
  }
  return `${esc(p.name)}, inscrito(a) no CPF sob o nº ${esc(cpfMask(p.document))}, e-mail ${esc(p.email)}`;
}

function vehicles(list: PartnerContractVehicleDoc[], partnerRole: string): string {
  if (list.length === 0) return "<p>[Inclua os veículos do contrato antes de gerar o documento.]</p>";
  return `<ul>${list
    .map(
      (v) =>
        `<li>${esc(v.brandModel)} ${v.year}${v.color ? `, cor ${esc(v.color)}` : ""}, placa ${esc(plateMask(v.plate))}, chassi ${esc(v.chassis)}, RENAVAM ${esc(v.renavam)}, valor pago pelo ${partnerRole} ${v.acquisitionValue != null ? money(v.acquisitionValue) : "[a informar]"}</li>`,
    )
    .join("")}</ul>`;
}

/**
 * The contribution term (22/11/2026, the Italo deal): the partner paid for the
 * vehicles, invoiced and registered in the company's name; at the end the
 * company transfers the vehicles themselves — not the money back. Signed
 * together with the contract, which it is part of. A base text: the staff
 * adjusts it in the editor (with the AI) like the contract.
 */
function contributionTerm(vars: PartnerContractDocVars): string {
  const { company, contract } = vars;
  // Same roles as the contract: EMPRESA/PARCEIRO (investment) or ADMINISTRADORA/PROPRIETÁRIO (management).
  const investment = contract.type === "INVESTMENT";
  const co = investment ? "EMPRESA" : "ADMINISTRADORA";
  const pa = investment ? "PARCEIRO" : "PROPRIETÁRIO";
  const values = vars.vehicles.map((v) => v.acquisitionValue);
  const total = values.length > 0 && values.every((v) => v != null) ? values.reduce((s, v) => s + (v as number), 0) : null;
  return `<h1>TERMO DE RECONHECIMENTO DE APORTE E OBRIGAÇÃO DE TRANSFERÊNCIA DOS BENS</h1>
<p><strong>${co}:</strong> ${esc(company.legalName)}, pessoa jurídica de direito privado, inscrita no CNPJ sob o nº ${esc(company.cnpj)}, com sede à ${esc(company.address)}, CEP ${esc(company.zip)}, neste ato representada por ${esc(company.representative)}.</p>
<p><strong>${pa}:</strong> ${partnerQualification(vars)}.</p>
<p>Este termo integra o contrato código ${esc(contract.code)} (o CONTRATO), é assinado junto com ele e se rege pelas cláusulas seguintes.</p>
<h2>CLÁUSULA PRIMEIRA – DO RECONHECIMENTO DO APORTE</h2>
<p>1.1. As partes reconhecem que os veículos abaixo foram adquiridos mediante pagamentos feitos diretamente pelo ${pa}, com recursos próprios, tendo os documentos fiscais sido emitidos e o registro sido feito em nome da ${co}:</p>
${vehicles(vars.vehicles, pa)}
${total != null ? `<p>1.2. O valor total aportado pelo ${pa} na aquisição dos veículos é de ${money(total)}.</p>` : "<p>1.2. O valor aportado em cada veículo consta da lista acima.</p>"}
<p>1.3. O registro dos veículos em nome da ${co} atende à operação de locação prevista no CONTRATO e não afasta os direitos do ${pa} reconhecidos neste termo.</p>
<h2>CLÁUSULA SEGUNDA – DA OBRIGAÇÃO DE TRANSFERÊNCIA DOS BENS</h2>
<p>2.1. Encerrado o CONTRATO por qualquer motivo, a ${co} transferirá ao ${pa} a propriedade dos veículos listados na Cláusula Primeira que ainda integrarem o CONTRATO, no estado de conservação em que se encontrarem, considerado o desgaste natural do uso.</p>
<p>2.2. O direito do ${pa} é à transferência dos próprios veículos, e não à restituição em dinheiro do valor aportado, à recompra dos veículos ou à preservação do seu valor de aquisição. A depreciação decorrente do uso regular e do tempo não gera obrigação de recomposição pela ${co}.</p>
<p>2.3. A transferência será preparada durante o aviso prévio do CONTRATO e concluída em até 30 (trinta) dias depois de encerradas ou transferidas as locações em curso e feito o acerto final dos valores.</p>
<p>2.4. Os custos da transferência (taxas do órgão de trânsito, vistoria, emolumentos e similares) ficam a cargo do ${pa}, que também regulariza o IPVA, o licenciamento e as demais obrigações do veículo que o CONTRATO lhe atribui. A ${co} assina os documentos e pratica os atos que lhe cabem como titular registral.</p>
<p>2.5. Enquanto vigorar o CONTRATO, a ${co} não alienará nem onerará os veículos sem a concordância expressa do ${pa}.</p>
<h2>CLÁUSULA TERCEIRA – DO SINISTRO, ROUBO E PERDA TOTAL</h2>
<p>3.1. Em caso de roubo, furto sem recuperação ou perda total de veículo, a indenização do seguro efetivamente recebida pela ${co} será destinada ao ${pa}, observados a apólice, a franquia e os direitos de terceiros, e o veículo deixará de integrar o CONTRATO.</p>
<p>3.2. A ausência, a recusa ou a insuficiência de cobertura do seguro não obriga a ${co} a restituir o valor de aquisição do veículo, ressalvados os prejuízos decorrentes de falha própria comprovada.</p>
<p>3.3. Veículo recuperado após roubo ou furto volta a integrar o CONTRATO, ou é transferido ao ${pa} se o CONTRATO já tiver sido encerrado.</p>
<h2>CLÁUSULA QUARTA – DAS DISPOSIÇÕES GERAIS</h2>
<p>4.1. Este termo é parte do CONTRATO e com ele deve ser interpretado; sobre a transferência dos veículos, prevalece o disposto neste termo.</p>
<p>4.2. As obrigações deste termo obrigam as partes e seus sucessores e permanecem exigíveis após o encerramento do CONTRATO, até a transferência de todos os veículos.</p>
<p>4.3. Fica eleito o foro da comarca de ${esc(company.city)} para dirimir quaisquer questões oriundas deste termo.</p>
<p>${esc(company.city)}, ${short(new Date())}.</p>`;
}

/**
 * "Outro termo": a free document named by the staff — the parties, the link
 * to the contract and a place to write; the rest is written in the editor
 * (or by the assistant).
 */
function customTerm(title: string, vars: PartnerContractDocVars): string {
  const { company, contract } = vars;
  const investment = contract.type === "INVESTMENT";
  const companyRole = investment ? "EMPRESA" : "ADMINISTRADORA";
  const partnerRole = investment ? "PARCEIRO" : "PROPRIETÁRIO";
  return `<h1>${esc(title.toUpperCase())}</h1>
<p><strong>${companyRole}:</strong> ${esc(company.legalName)}, pessoa jurídica de direito privado, inscrita no CNPJ sob o nº ${esc(company.cnpj)}, com sede à ${esc(company.address)}, CEP ${esc(company.zip)}, neste ato representada por ${esc(company.representative)}.</p>
<p><strong>${partnerRole}:</strong> ${partnerQualification(vars)}.</p>
<p>Este termo integra o contrato de parceria código ${esc(contract.code)} (o CONTRATO), é assinado junto com ele e se rege pelas cláusulas seguintes.</p>
<h2>CLÁUSULA PRIMEIRA</h2>
<p>[Escreva aqui o conteúdo do termo.]</p>
<h2>CLÁUSULA SEGUNDA – DAS DISPOSIÇÕES GERAIS</h2>
<p>2.1. Este termo é parte do CONTRATO e com ele deve ser interpretado. As demais cláusulas do CONTRATO permanecem como estão.</p>
<p>2.2. Fica eleito o foro da comarca de ${esc(company.city)} para dirimir quaisquer questões oriundas deste termo.</p>
<p>${esc(company.city)}, ${short(new Date())}.</p>`;
}

/** The base text of another document of a partner contract, merged with its data. */
export function partnerInstrumentBody(
  instrument: Pick<PartnerContractInstrument, "kind" | "title">,
  vars: PartnerContractDocVars,
): string {
  switch (instrument.kind) {
    case "CONTRIBUTION_TERM":
      return contributionTerm(vars);
    case "CUSTOM":
      return customTerm(instrumentTitle(instrument), vars);
  }
}
