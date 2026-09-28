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
    `Olá! Sou ${input.customerName}. Acabei de enviar meus dados pelo site da ${input.companyName}.`,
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

  lines.push("", "Podemos seguir com a locação?");
  return lines.join("\n");
}

/** Link do WhatsApp com a mensagem pronta (número já só-dígitos com DDI). */
export function whatsappUrl(number: string, message: string): string {
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}
