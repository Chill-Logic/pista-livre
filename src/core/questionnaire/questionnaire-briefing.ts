import type { Plan } from "../plans/plan.entity";

export interface BriefingInput {
  customerName: string;
  companyName: string;
  plan: Plan | null;
  /** Veículo de interesse declarado no início (modelo do estoque ou sugestão). */
  desiredVehicle: string | null;
  /** Preço e prazo já formatados pela apresentação (PT-BR). */
  planPrice: string | null;
  planTerms: string | null;
}

/** Sufixos societários no fim do nome — não se usam numa conversa. */
const LEGAL_SUFFIX = /[\s,.-]+(ltda|me|epp|eireli|mei|s\/?a|s\.a\.?)\.?$/i;

const LOWERCASE_WORDS = new Set(["de", "da", "do", "das", "dos", "e"]);

function titleCase(name: string): string {
  return name
    .toLowerCase()
    .split(/\s+/)
    .map((word, i) =>
      i > 0 && LOWERCASE_WORDS.has(word)
        ? word
        : word.charAt(0).toUpperCase() + word.slice(1),
    )
    .join(" ");
}

/**
 * Nome da empresa como ela se apresenta ao cliente, e não como consta no
 * registro: sem sufixo societário e sem CAIXA ALTA. É uma conversa de WhatsApp,
 * não um contrato — "PISTA LIVRE LOCACOES LTDA" vira "Pista Livre Locacoes".
 * O nome fantasia cadastrado ainda manda: se ele já for curto, nada muda.
 */
export function friendlyCompanyName(name: string): string {
  let out = name.trim();
  for (let i = 0; i < 3 && LEGAL_SUFFIX.test(out); i += 1) {
    out = out.replace(LEGAL_SUFFIX, "").trim();
  }
  if (out === out.toUpperCase()) out = titleCase(out);
  return out || name.trim();
}

/** Primeiro nome — é assim que a pessoa se apresenta numa conversa. */
function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? fullName.trim();
}

/**
 * Mensagem que o cliente envia à locadora ao concluir o questionário. É ELE quem
 * manda (abre o WhatsApp dele já escrito), então o texto é em primeira pessoa e
 * traz só o que o atendente precisa pra continuar a conversa.
 *
 * NÃO carrega CPF, RG nem endereço: a URL do wa.me fica em histórico de
 * navegador e logs de proxy, e esses dados já estão salvos no sistema.
 */
export function buildRegistrationBriefing(input: BriefingInput): string {
  const lines = [
    `Olá! Sou ${firstName(input.customerName)}. Acabei de enviar meus dados pelo site da ${friendlyCompanyName(input.companyName)}.`,
    "",
  ];

  if (input.plan) {
    lines.push(`Plano escolhido: ${input.plan.name}`);
    if (input.planPrice) lines.push(`Valor: ${input.planPrice}`);
    if (input.planTerms) lines.push(`Condições: ${input.planTerms}`);
  }
  if (input.desiredVehicle) {
    lines.push(`Veículo de interesse: ${input.desiredVehicle}`);
  }

  lines.push("", "Gostaria de seguir para a locação.");
  return lines.join("\n");
}

/** Link do WhatsApp com a mensagem pronta (número já só-dígitos com DDI). */
export function whatsappUrl(number: string, message: string): string {
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}
