import type { CustomerDebtOrigin } from "@/core/customer-debts/customer-debt.entity";
import type { NotFoundEntity } from "@/core/shared/errors";
/**
 * Presentation-layer translations for domain enum values. The domain keeps its
 * English codes (VehicleStatus, PaymentStatus…); this maps them to the
 * Portuguese labels shown in the UI. Keys are the raw enum values.
 */
import type { DocumentOwnerType } from "@/core/documents/document.entity";

export const VEHICLE_STATUS_LABELS: Record<string, string> = {
  AVAILABLE: "Disponível",
  IN_CONTRACTING: "Em contratação",
  RESERVED: "Reservado",
  RENTED: "Alugado",
  MAINTENANCE: "Manutenção",
  INACTIVE: "Inativo",
};

export function vehicleStatusLabel(status: string): string {
  return VEHICLE_STATUS_LABELS[status] ?? status;
}

export const RATE_PERIOD_LABELS: Record<string, string> = {
  DAILY: "Diária",
  WEEKLY: "Semanal",
  MONTHLY: "Mensal",
  YEARLY: "Anual",
};

// Short suffix for prices, e.g. "R$ 180,00 /dia".
export const RATE_PERIOD_SUFFIX: Record<string, string> = {
  DAILY: "dia",
  WEEKLY: "semana",
  MONTHLY: "mês",
  YEARLY: "ano",
};

export function ratePeriodLabel(period: string): string {
  return RATE_PERIOD_LABELS[period] ?? period;
}

export function ratePeriodSuffix(period: string): string {
  return RATE_PERIOD_SUFFIX[period] ?? period;
}

export const USER_ROLE_LABELS: Record<string, string> = {
  ADMIN: "Administrador",
  AGENT: "Agente",
};

export function userRoleLabel(role: string): string {
  return USER_ROLE_LABELS[role] ?? role;
}

export const RENTAL_STATUS_LABELS: Record<string, string> = {
  DRAFT: "Rascunho",
  RESERVED: "Reservada",
  CONTRACT_PENDING: "Aguardando assinatura",
  SIGNED: "Assinado",
  AWAITING_CAUTION: "Aguardando caução",
  AWAITING_DELIVERY: "Aguardando entrega",
  ACTIVE: "Ativa",
  RETURNED: "Encerrada",
  CANCELLED: "Cancelada",
  WITHDRAWN: "Desistência",
};

export function rentalStatusLabel(status: string): string {
  return RENTAL_STATUS_LABELS[status] ?? status;
}

export const CAUTION_TYPE_LABELS: Record<string, string> = {
  FIXED: "Fixo (depósito único)",
  WEEKLY: "Parcelada semanal",
  INSTALLMENTS: "Parcelada (entrada + saldos)",
};

export function cautionTypeLabel(type: string): string {
  return CAUTION_TYPE_LABELS[type] ?? type;
}

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  PIX: "PIX",
  BOLETO: "Boleto",
  CREDIT_CARD: "Cartão de crédito",
};

export function paymentMethodLabel(method: string): string {
  return PAYMENT_METHOD_LABELS[method] ?? method;
}

export const PROPOSAL_STATUS_LABELS: Record<string, string> = {
  SENT: "Enviada",
  ACCEPTED: "Aceita",
  REJECTED: "Recusada",
};
export function proposalStatusLabel(status: string): string {
  return PROPOSAL_STATUS_LABELS[status] ?? status;
}

export const PAYMENT_PURPOSE_LABELS: Record<string, string> = {
  CAUTION: "Caução",
  RENT: "Aluguel",
  FINE: "Multa",
  DAMAGES: "Avarias e danos",
  SETTLEMENT: "Acerto de contas",
  CLAIM: "Sinistro",
  OTHER: "Outro",
  BALANCE: "Saldo devedor",
};

export function paymentPurposeLabel(purpose: string): string {
  return PAYMENT_PURPOSE_LABELS[purpose] ?? purpose;
}

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  PENDING: "Pendente",
  CONFIRMED: "Confirmado",
  RECEIVED: "Pago",
  OVERDUE: "Vencido",
  REFUNDED: "Estornado",
  FAILED: "Falhou",
};

export function paymentStatusLabel(status: string): string {
  return PAYMENT_STATUS_LABELS[status] ?? status;
}

export const INVOICE_STATUS_LABELS: Record<string, string> = {
  SCHEDULED: "Agendada",
  SYNCHRONIZED: "Sincronizada",
  AUTHORIZED: "Autorizada",
  PROCESSING_CANCELLATION: "Cancelando",
  CANCELED: "Cancelada",
  CANCELLATION_DENIED: "Cancelamento negado",
  ERROR: "Erro",
};

export function invoiceStatusLabel(status: string): string {
  return INVOICE_STATUS_LABELS[status] ?? status;
}

export const RENT_BILLING_TIMING_LABELS: Record<string, string> = {
  CYCLE_START: "Início do ciclo (pré-pago)",
  CYCLE_END: "Fim do ciclo (pós-pago)",
};

export function rentBillingTimingLabel(timing: string): string {
  return RENT_BILLING_TIMING_LABELS[timing] ?? timing;
}

export const REIMBURSEMENT_STATUS_LABELS: Record<string, string> = {
  PENDING: "Aguardando análise",
  APPROVED: "Aprovado · aguardando pagamento",
  REJECTED: "Recusado",
  PAID: "Pago",
  FAILED: "Falhou",
};

export function reimbursementStatusLabel(status: string): string {
  return REIMBURSEMENT_STATUS_LABELS[status] ?? status;
}

export const PIX_KEY_TYPE_LABELS: Record<string, string> = {
  CPF: "CPF",
  CNPJ: "CNPJ",
  EMAIL: "E-mail",
  PHONE: "Telefone",
  EVP: "Chave aleatória",
};

export function pixKeyTypeLabel(type: string): string {
  return PIX_KEY_TYPE_LABELS[type] ?? type;
}

// Tipos de lançamento do extrato Asaas (financialTransactions). Só os comuns;
// desconhecidos caem no prettify (troca _ por espaço, Capitaliza).
export const TRANSACTION_TYPE_LABELS: Record<string, string> = {
  PAYMENT_RECEIVED: "Cobrança recebida",
  PAYMENT_FEE: "Taxa da cobrança",
  PAYMENT_MESSAGING_NOTIFICATION_FEE: "Taxa de notificação",
  INSTANT_TEXT_MESSAGE_FEE: "Taxa de SMS/WhatsApp",
  PAYMENT_REFUND: "Estorno de cobrança",
  PAYMENT_REVERSAL: "Reversão de cobrança",
  PAYMENT_CHARGEBACK: "Chargeback",
  TRANSFER: "Transferência enviada",
  TRANSFER_FEE: "Taxa de transferência",
  PIX_TRANSACTION_CREDIT: "Pix recebido",
  PIX_TRANSACTION_DEBIT: "Pix enviado",
  PIX_TRANSACTION_CREDIT_REFUND: "Estorno de Pix (recebido)",
  PIX_TRANSACTION_DEBIT_REFUND: "Estorno de Pix (enviado)",
  BILL_PAYMENT: "Pagamento de conta",
  BILL_PAYMENT_FEE: "Taxa de pagamento de conta",
  ASAAS_CARD_TRANSACTION: "Compra no cartão Asaas",
  ASAAS_CARD_TRANSACTION_FEE: "Taxa do cartão Asaas",
  CREDIT_CARD_FEE: "Taxa de cartão",
  RECEIVED_INSTANT_CREDIT: "Antecipação recebida",
  INTERNAL_TRANSFER_CREDIT: "Transferência interna (crédito)",
  INTERNAL_TRANSFER_DEBIT: "Transferência interna (débito)",
  // Asaas — taxas de serviços avulsos
  INVOICE_FEE: "Taxa de nota fiscal",
  PAYMENT_DUNNING_FEE: "Taxa de negativação",
  PAYMENT_DUNNING_RECEIVED_FEE: "Taxa de negativação recebida",
  PAYMENT_SMS_NOTIFICATION_FEE: "Taxa de SMS",
  PHONE_CALL_NOTIFICATION_FEE: "Taxa de ligação",
  POSTAL_SERVICE_FEE: "Taxa de correio",
  REFUND_REQUEST_FEE: "Taxa de estorno",
  CHARGEBACK: "Chargeback",
  CHARGEBACK_REVERSAL: "Reversão de chargeback",
  CASHBACK: "Cashback",
  PROMOTIONAL_CODE_CREDIT: "Crédito promocional",
  BACEN_JUDICIAL_LOCK: "Bloqueio judicial",
  BACEN_JUDICIAL_UNLOCK: "Desbloqueio judicial",
  // Banco Inter (extrato v2: `tipoTransacao`)
  PIX: "Pix",
  PAGAMENTO: "Pagamento",
  TRANSFERENCIA: "Transferência",
  BOLETO_COBRANCA: "Boleto recebido",
  DEPOSITO_BOLETO: "Depósito por boleto",
  TARIFA: "Tarifa",
  ESTORNO: "Estorno",
  CHEQUE: "Cheque",
  INVESTIMENTO: "Investimento",
  JUROS: "Juros",
  IMPOSTO: "Imposto",
  MULTA: "Multa",
  DEBITO_EM_CONTA: "Débito em conta",
  CREDITO_EM_CONTA: "Crédito em conta",
  ANTECIPACAO_RECEBIVEIS: "Antecipação de recebíveis",
  DOMICILIO_CARTAO: "Recebimento de cartão",
  CARTAO: "Cartão",
  OUTROS: "Outros",
};

export function transactionTypeLabel(type: string | null): string {
  if (!type) return "—";
  if (TRANSACTION_TYPE_LABELS[type]) return TRANSACTION_TYPE_LABELS[type];
  const pretty = type.toLowerCase().replace(/_/g, " ");
  return pretty.charAt(0).toUpperCase() + pretty.slice(1);
}

export const WEEKDAY_LABELS = [
  "Domingo",
  "Segunda-feira",
  "Terça-feira",
  "Quarta-feira",
  "Quinta-feira",
  "Sexta-feira",
  "Sábado",
];

export function weekdayLabel(day: number | null): string {
  return day == null ? "—" : (WEEKDAY_LABELS[day] ?? String(day));
}

/** "domingo" / "sábado e domingo" — dias da semana em minúsculas, em ordem. */
export function weekdayListLabel(days: readonly number[]): string {
  const names = [...days]
    .sort((a, b) => a - b)
    .map((d) => (WEEKDAY_LABELS[d] ?? String(d)).toLowerCase());
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} e ${names[names.length - 1]}`;
}

/** "1 de novembro" — dia+mês da âncora anual, sempre lido em UTC. */
const dayMonthFmt = new Intl.DateTimeFormat("pt-BR", {
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});

/**
 * Como se lê o "dia de cobrança" do aluguel.
 *
 * Só a periodicidade SEMANAL tem um dia fixo guardado na locação
 * (`paymentWeekday`). Nas outras, a série é ancorada na data da PRIMEIRA
 * cobrança e anda de mês em mês (ou de ano em ano) a partir dela — não há campo
 * a exibir, e o rótulo vem da própria série (`anchor` = último vencimento de
 * aluguel emitido). Sem nenhuma cobrança ainda, o dia simplesmente não existe.
 */
export function billingDayLabel(input: {
  ratePeriod: string;
  paymentWeekday: number | null;
  anchor: Date | null;
  /** Dias sem cobrança na diária (0=Dom..6=Sáb). */
  skipWeekdays?: readonly number[];
  /** Início da locação: o semanal sem dia gravado ancora nele até a 1ª cobrança. */
  start?: Date | null;
}): string {
  const { ratePeriod, paymentWeekday, anchor, skipWeekdays = [], start } = input;
  switch (ratePeriod) {
    case "DAILY":
      return skipWeekdays.length === 0
        ? "Todos os dias"
        : `Todos os dias, exceto ${weekdayListLabel(skipWeekdays)}`;
    case "WEEKLY":
      // Sem dia gravado, a série anda de 7 em 7 a partir da última cobrança (ou
      // do início, antes da 1ª) — é esse o dia em que ela cai.
      return weekdayLabel(
        paymentWeekday ??
          (anchor ? new Date(anchor).getUTCDay() : start ? new Date(start).getUTCDay() : null),
      );
    case "MONTHLY":
      return anchor
        ? `Todo dia ${new Date(anchor).getUTCDate()}`
        : "A definir na 1ª cobrança";
    case "YEARLY":
      return anchor
        ? `Todo dia ${dayMonthFmt.format(new Date(anchor))}`
        : "A definir na 1ª cobrança";
    default:
      return "—";
  }
}

/** Como a série de cobranças anda a partir da primeira, por periodicidade. */
export const RENT_SERIES_HINTS: Record<string, string> = {
  DAILY: "As próximas seguem dia a dia a partir dela.",
  WEEKLY: "As próximas seguem de 7 em 7 dias a partir dela.",
  MONTHLY: "As próximas caem no mesmo dia dos meses seguintes.",
  YEARLY: "As próximas caem na mesma data dos anos seguintes.",
};

export function rentSeriesHint(period: string): string {
  return (
    RENT_SERIES_HINTS[period] ?? "As próximas seguem a periodicidade da locação."
  );
}

export const INSPECTION_TYPE_LABELS: Record<string, string> = {
  FULL: "Vistoria completa",
  KM: "Leitura de km",
};

export function inspectionTypeLabel(type: string): string {
  return INSPECTION_TYPE_LABELS[type] ?? type;
}

export const INSPECTION_ACTOR_LABELS: Record<string, string> = {
  LESSOR: "Locadora",
  LESSEE: "Locatário",
};

export function inspectionActorLabel(actor: string): string {
  return INSPECTION_ACTOR_LABELS[actor] ?? actor;
}

export const MAINTENANCE_TYPE_LABELS: Record<string, string> = {
  PREVENTIVE: "Preventiva",
  CORRECTIVE: "Corretiva",
  REVISION: "Revisão",
  OTHER: "Outra",
};

export function maintenanceTypeLabel(type: string): string {
  return MAINTENANCE_TYPE_LABELS[type] ?? type;
}

// "Fornecedores" virou "Custos fixos" na interface (decisão do dono, 2026-11-08);
// o código segue chamando de supplier.
export const SUPPLIER_SCOPE_LABELS: Record<string, string> = {
  COMPANY: "Da empresa",
  VEHICLE: "Por veículo",
};

export function supplierScopeLabel(scope: string): string {
  return SUPPLIER_SCOPE_LABELS[scope] ?? scope;
}

// Como a conta do custo fixo chega (só faz diferença no escopo Veículo).
export const SUPPLIER_BILLING_LABELS: Record<string, string> = {
  SINGLE: "Uma conta por mês",
  PER_VEHICLE: "Uma conta por veículo",
};

// Situação de um item da conta do mês. Sem "vencido": a tela é de organização.
/** Currency of a cost (the cash is always in reais). */
export const CURRENCY_LABELS: Record<string, string> = {
  BRL: "Real (R$)",
  USD: "Dólar (US$)",
  EUR: "Euro (€)",
};

/** Whose card it is. */
export const PAYMENT_CARD_HOLDER_LABELS: Record<string, string> = {
  COMPANY: "Da empresa",
  USER: "Da equipe",
};

/** How a company bill is paid (custo fixo, despesa avulsa). */
export const EXPENSE_PAYMENT_METHOD_LABELS: Record<string, string> = {
  PIX: "Pix",
  BOLETO: "Boleto",
  CREDIT_CARD: "Cartão de crédito",
  DEBIT_CARD: "Cartão de débito",
  AUTO_DEBIT: "Débito automático",
  TRANSFER: "Transferência",
  CASH: "Dinheiro",
};

export const EXPENSE_STATUS_LABELS: Record<string, string> = {
  OPEN: "Em aberto",
  PAID: "Pago",
  PARTIAL: "Pago em parte",
  WAIVED: "Sem cobrança",
};

// Uso da IA (tela só de admin): a tarefa, a origem e o provedor de cada chamada.
export const AI_SESSION_TYPE_LABELS: Record<string, string> = {
  contract_personalize: "Personalizar contrato",
  proposal_personalize: "Personalizar proposta",
  contract_chat: "Chat do contrato",
  proposal_chat: "Chat da proposta",
  partner_contract_chat: "Chat do contrato de parceiro",
  connection_test: "Teste de conexão",
  vehicle_document_read: "Leitura do documento do veículo",
  assistant_chat: "Assistente (fora do editor)",
  whatsapp_continuation: "WhatsApp: a conversa é com o bot?",
  customer_document_read: "Leitura de documento do cliente",
  contract_review: "Revisão do contrato (IA)",
};

export const AI_USAGE_ORIGIN_LABELS: Record<string, string> = {
  RENTAL: "Locação",
  LEAD: "Lead",
  CONTRACT_DRAFT: "Contrato (rascunho)",
  PROPOSAL_DRAFT: "Proposta avulsa",
  PARTNER_CONTRACT: "Contrato de parceiro",
  INTEGRATION_TEST: "Integrações",
  VEHICLE_DOCUMENT: "Cadastro de veículo",
  ASSISTANT: "Assistente",
  CUSTOMER_DOCUMENT: "Cadastro de cliente",
};

export const AI_PROVIDER_LABELS: Record<string, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  gemini: "Google Gemini",
};

// De onde vem o item da conta do mês.
export const EXPENSE_KIND_LABELS: Record<string, string> = {
  FIXED: "Custo fixo",
  DEBT: "Parcela de dívida",
  ONE_OFF: "Avulsa",
};

export const MAINTENANCE_SERVICE_LABELS: Record<string, string> = {
  FLUIDS: "Troca de fluidos",
  PARTS: "Substituição de peças",
  TIRES: "Pneus",
  BRAKES: "Freios",
  SUSPENSION: "Suspensão",
  ELECTRICAL: "Parte elétrica",
  REVISION: "Revisão geral",
  BODYWORK: "Funilaria/pintura",
  OTHER: "Outros",
};

/** Quem pagou a manutenção (análise de manutenção). A fonte é o core. */
export { MAINTENANCE_PAYER_LABELS } from "@/core/analytics/maintenance-analysis";
export { MAINTENANCE_PAID_BY_LABELS } from "@/core/maintenances/maintenance-payer";

export function maintenanceServiceLabel(service: string): string {
  return MAINTENANCE_SERVICE_LABELS[service] ?? service;
}

export const LEAD_STATUS_LABELS: Record<string, string> = {
  NEW: "Novo",
  CONTACTED: "Contatado",
  QUALIFYING: "Qualificando",
  DOCUMENTS: "Documentos",
  CONTRACT: "Contrato",
  WON: "Efetivado",
  LOST: "Perdido",
};

export function leadStatusLabel(status: string): string {
  return LEAD_STATUS_LABELS[status] ?? status;
}

export const LEAD_ACTIVITY_LABELS: Record<string, string> = {
  NOTE: "Anotação",
  FIRST_CONTACT: "Primeiro contato",
  CALL: "Ligação",
  CONTACT_ATTEMPT: "Tentativa de contato",
  WHATSAPP: "WhatsApp",
  MEETING: "Reunião / visita",
  STATUS_CHANGE: "Mudança de estágio",
};

export function leadActivityTypeLabel(type: string): string {
  return LEAD_ACTIVITY_LABELS[type] ?? type;
}

/**
 * Rótulo PT de cada tipo de dono de documento. É um `Record` EXAUSTIVO sobre
 * `DocumentOwnerType` de propósito: ao adicionar um tipo novo ao domínio, o
 * `tsc` quebra aqui até o rótulo existir — foi assim que COMPANY/LEAD/
 * LEAD_ACTIVITY ficaram invisíveis no navegador de documentos.
 */
/**
 * O sistema NUNCA escreve "Cliente" em quem não assinou contrato: a linha em
 * Customer existe porque o contrato precisa dos dados da pessoa, não porque ela
 * já fechou negócio.
 */
/** Eventos de notificação do Asaas (o "quando avisar"). */
export const ASAAS_NOTIFICATION_EVENT_LABELS: Record<string, string> = {
  PAYMENT_CREATED: "Cobrança criada",
  PAYMENT_UPDATED: "Cobrança alterada",
  PAYMENT_DUEDATE_WARNING: "Aviso antes do vencimento",
  PAYMENT_RECEIVED: "Pagamento recebido",
  PAYMENT_OVERDUE: "Cobrança vencida",
  SEND_LINHA_DIGITAVEL: "Envio da linha digitável",
};

export function asaasNotificationEventLabel(event: string): string {
  return ASAAS_NOTIFICATION_EVENT_LABELS[event] ?? event;
}

export const CUSTOMER_STATUS_LABELS: Record<string, string> = {
  PROSPECT: "Cadastro",
  ACTIVE: "Cliente",
};

export function customerStatusLabel(status: string): string {
  return CUSTOMER_STATUS_LABELS[status] ?? status;
}

export const DOCUMENT_OWNER_LABELS: Record<DocumentOwnerType, string> = {
  VEHICLE: "Veículos",
  CUSTOMER: "Clientes",
  RENTAL: "Locações",
  INSPECTION: "Vistorias",
  MAINTENANCE: "Manutenções",
  SUPPLIER: "Custos fixos",
  COMPANY: "Empresa",
  LEAD: "Leads (CRM)",
  LEAD_ACTIVITY: "Atividades de lead",
  PROPOSAL: "Propostas",
  REIMBURSEMENT: "Reembolsos",
  PAYMENT: "Pagamentos",
  DEBT: "Dívidas da empresa",
  DEBT_PAYMENT: "Pagamentos de dívida",
  CUSTOMER_DEBT: "Débitos de cliente",
  EXPENSE: "Despesas",
  PARTNER_CONTRACT: "Contratos de parceiro",
  AI_ATTACHMENT: "Anexos enviados à IA",
  USER: "Usuários",
  PARTNER: "Parceiros",
  NOTE: "Notas",
  MAINTENANCE_REQUEST: "Pedidos de manutenção",
  SUPPORT_TICKET: "Atendimentos (WhatsApp)",
  PARTNER_PAYOUT_PAYMENT: "Repasses a parceiros",
  PARTNER_EXPENSE: "Despesas de parceiros",
};

export const MAINTENANCE_REQUEST_STATUS_LABELS: Record<string, string> = {
  OPEN: "Em aberto",
  DONE: "Resolvido",
  DISMISSED: "Dispensado",
};

/** Tipo do pedido de manutenção (05/12/2026). */
export const MAINTENANCE_REQUEST_KIND_LABELS: Record<string, string> = {
  PREVENTIVE: "Preventiva",
  CORRECTIVE: "Corretiva",
};

/** Regra de manutenção da locação (05/12/2026). */
export const MAINTENANCE_RULE_LABELS: Record<string, string> = {
  COMPANY: "Empresa arca com a manutenção",
  CUSTOMER_OIL: "Cliente cuida do óleo",
};

export const MAINTENANCE_REQUEST_ORIGIN_LABELS: Record<string, string> = {
  CUSTOMER: "Cliente, pelo portal",
  STAFF: "Equipe",
  ASSISTANT: "Livrinho",
};

export const CUSTOMER_DEBT_ORIGIN_LABELS: Record<CustomerDebtOrigin, string> = {
  CLAIM: "Sinistro",
  DAMAGES: "Avaria",
  TRAFFIC_FINE: "Multa de trânsito",
  SETTLEMENT: "Acerto de contas",
  OTHER: "Outro",
};

export function customerDebtOriginLabel(origin: string): string {
  return CUSTOMER_DEBT_ORIGIN_LABELS[origin as CustomerDebtOrigin] ?? origin;
}

export function documentOwnerLabel(ownerType: string): string {
  return DOCUMENT_OWNER_LABELS[ownerType as DocumentOwnerType] ?? ownerType;
}

export const SIGNATURE_REQUEST_STATUS_LABELS: Record<string, string> = {
  DRAFT: "Rascunho",
  SENDING: "Enviando para assinatura",
  SENT: "Aguardando assinatura",
  SIGNED: "Assinado",
  REFUSED: "Recusado",
  CANCELED: "Cancelado",
};

export function signatureRequestStatusLabel(status: string): string {
  return SIGNATURE_REQUEST_STATUS_LABELS[status] ?? status;
}

export const SIGNER_ROLE_LABELS: Record<string, string> = {
  LESSEE: "Locatário",
  LESSOR: "Locador",
  WITNESS: "Testemunha",
  GUARANTOR: "Avalista",
  JOINT_DEBTOR: "Devedor solidário",
  CONTRACTOR: "Contratante",
  PARTY: "Parte",
  INTERVENING: "Interveniente",
  SIGN: "Assinar",
};

export function signerRoleLabel(role: string): string {
  return SIGNER_ROLE_LABELS[role] ?? role;
}

export const SIGNER_CHANNEL_LABELS: Record<string, string> = {
  EMAIL: "E-mail",
  WHATSAPP: "WhatsApp",
  SMS: "SMS",
  NONE: "Não avisar",
};

export function signerChannelLabel(channel: string): string {
  return SIGNER_CHANNEL_LABELS[channel] ?? channel;
}

export const SIGNATURE_SIGNER_STATUS_LABELS: Record<string, string> = {
  PENDING: "Pendente",
  SIGNED: "Assinou",
  REFUSED: "Recusou",
};

export function signatureSignerStatusLabel(status: string): string {
  return SIGNATURE_SIGNER_STATUS_LABELS[status] ?? status;
}

// A natureza do débito — rótulo, só. Quem decide custo é `countsAsCost`, e a
// quem pertence é `vehicleId`.
export const DEBT_KIND_LABELS: Record<string, string> = {
  LOAN: "Empréstimo",
  FINANCING: "Financiamento",
  OTHER: "Outro",
};

export function debtKindLabel(kind: string): string {
  return DEBT_KIND_LABELS[kind] ?? kind;
}

// De quem a empresa pegou emprestado (débitos no Financeiro).
export const DEBT_LENDER_TYPE_LABELS: Record<string, string> = {
  CUSTOMER: "Cliente",
  SUPPLIER: "Custo fixo",
  USER: "Equipe",
  OTHER: "Outro",
};

export function debtLenderTypeLabel(type: string): string {
  return DEBT_LENDER_TYPE_LABELS[type] ?? type;
}

// Como ler o % de juros de um débito da empresa.
export const DEBT_INTEREST_PERIOD_LABELS: Record<string, string> = {
  TOTAL: "sobre o valor original",
  MONTHLY: "ao mês",
  YEARLY: "ao ano",
};

/** Unidade de tempo da dívida, para "em 5,2 mês(es)" / "em 1,5 ano(s)". */
export const DEBT_INTEREST_PERIOD_UNIT: Record<string, string> = {
  MONTHLY: "mês(es)",
  YEARLY: "ano(s)",
};

export const DEBT_INTEREST_MODE_LABELS: Record<string, string> = {
  SIMPLE: "simples",
  COMPOUND: "compostos",
};

export const DEBT_INSTALLMENT_STATUS_LABELS: Record<string, string> = {
  PAID: "Paga",
  PARTIAL: "Parcial",
  OVERDUE: "Vencida",
  OPEN: "A vencer",
};

export function debtInstallmentStatusLabel(status: string): string {
  return DEBT_INSTALLMENT_STATUS_LABELS[status] ?? status;
}

export const DEBT_INTEREST_BASE_LABELS: Record<string, string> = {
  PRINCIPAL: "o valor emprestado",
  OUTSTANDING: "o saldo devedor",
};

export function debtInterestBaseLabel(base: string): string {
  return DEBT_INTEREST_BASE_LABELS[base] ?? base;
}

export function debtInterestModeLabel(mode: string): string {
  return DEBT_INTEREST_MODE_LABELS[mode] ?? mode;
}

export function debtInterestPeriodLabel(period: string): string {
  return DEBT_INTEREST_PERIOD_LABELS[period] ?? period;
}

/** Rótulo da origem de uma linha de extrato. */
export const STATEMENT_SOURCE_LABELS: Record<string, string> = {
  ASAAS: "Asaas",
  INTER: "Banco Inter",
};

export function statementSourceLabel(source: string): string {
  return STATEMENT_SOURCE_LABELS[source] ?? source;
}

// Motivos da rescisão da locação (marcação múltipla; "Outro" pede texto).
export const RENTAL_TERMINATION_REASON_LABELS: Record<string, string> = {
  END_OF_TERM: "Fim do contrato / devolução",
  CUSTOMER_REQUEST: "Pedido do cliente",
  NON_PAYMENT: "Inadimplência",
  VEHICLE_REPOSSESSED: "Veículo recolhido",
  CLAIM: "Sinistro / roubo",
  BREACH: "Quebra de contrato",
  OTHER: "Outro",
};

/** "Inadimplência, Veículo recolhido" — o "Outro" vira o texto digitado. */
export function terminationReasonsLabel(reasons: readonly string[], otherReason: string | null): string {
  return reasons
    .map((r) => (r === "OTHER" && otherReason ? otherReason : (RENTAL_TERMINATION_REASON_LABELS[r] ?? r)))
    .join(", ");
}

// Área do parceiro.
export const PARTNER_DOCUMENT_TYPE_LABELS: Record<string, string> = {
  CPF: "CPF (pessoa)",
  CNPJ: "CNPJ (empresa)",
};

export const PARTNER_CONTRACT_TYPE_LABELS: Record<string, string> = {
  INVESTMENT: "Investimento",
  MANAGEMENT: "Administração",
};

export const PARTNER_CONTRACT_STATUS_LABELS: Record<string, string> = {
  DRAFT: "Rascunho",
  ACTIVE: "Ativo",
  ENDED: "Encerrado",
};

export const PARTNER_CONTRIBUTION_TYPE_LABELS: Record<string, string> = {
  ASSETS: "Em bens (os veículos)",
  CASH: "Em dinheiro",
};

export const PARTNER_SHARE_BASE_LABELS: Record<string, string> = {
  REVENUE: "Faturamento",
  PROFIT: "Lucro",
};

export const PARTNER_PAYOUT_FREQUENCY_LABELS: Record<string, string> = {
  WEEKLY: "Semanal",
  BIWEEKLY: "Quinzenal",
  MONTHLY: "Mensal",
};

export const PARTNER_COST_PAYER_LABELS: Record<string, string> = {
  COMPANY: "Empresa",
  PARTNER: "Parceiro",
  RENTER: "Locatário",
};

/** The vehicle costs a partner contract assigns (keys of `costs`). */
export const PARTNER_COST_LABELS: Record<string, string> = {
  maintenance: "Manutenção",
  insurance: "Seguro",
  tracker: "Rastreador",
  taxes: "IPVA e licenciamento",
  fines: "Multas",
};

/** "Não encontrado" per entity code (NotFoundError.entity). */
export const NOT_FOUND_LABELS: Record<NotFoundEntity, string> = {
  AdditionalDriver: "Condutor adicional não encontrado",
  AiAuditLog: "Registro da auditoria não encontrado",
  CampaignLink: "Link de campanha não encontrado",
  CatalogItem: "Item do catálogo não encontrado",
  Category: "Categoria não encontrada",
  Company: "Empresa não encontrada",
  Contract: "Contrato não encontrado",
  ContractDocument: "Documento do contrato não encontrado",
  ContractDraft: "Rascunho de contrato não encontrado",
  ContractTemplate: "Modelo de contrato não encontrado",
  Customer: "Cliente não encontrado",
  CustomerDebt: "Débito não encontrado",
  CustomerDebtPayment: "Pagamento do débito não encontrado",
  Debt: "Dívida não encontrada",
  DebtPayment: "Pagamento não encontrado",
  Document: "Documento não encontrado",
  DocumentFile: "Arquivo do documento não encontrado",
  Envelope: "Envelope de assinatura não encontrado",
  Expense: "Despesa não encontrada",
  Gap: "Lacuna não encontrada",
  Inspection: "Vistoria não encontrada",
  InspectionRequirement: "Exigência de vistoria não encontrada",
  LandingVersion: "Versão não encontrada",
  Lead: "Lead não encontrado",
  Maintenance: "Manutenção não encontrada",
  MaintenanceRequest: "Pedido de manutenção não encontrado",
  Note: "Nota não encontrada",
  OAuthClient: "Aplicativo não encontrado",
  OAuthGrant: "Autorização não encontrada",
  Partner: "Parceiro não encontrado",
  PartnerContract: "Contrato de parceiro não encontrado",
  PartnerContractVehicle: "Veículo do contrato de parceiro não encontrado",
  PartnerContractVersion: "Versão do contrato não encontrada",
  PartnerPayoutMonth: "Mês do extrato não encontrado",
  PartnerPayoutPayment: "Repasse pago não encontrado",
  PartnerContractExpense: "Despesa do contrato não encontrada",
  PartnerSavingsEntry: "Separação não encontrada",
  Payment: "Cobrança não encontrada",
  PaymentCard: "Cartão não encontrado",
  PaymentLink: "Link de pagamento não encontrado",
  PaymentMethod: "Método de pagamento não encontrado",
  Pix: "Pix não encontrado",
  Plan: "Plano não encontrado",
  Proposal: "Proposta não encontrada",
  ProposalTemplate: "Modelo de proposta não encontrado",
  Reimbursement: "Reembolso não encontrado",
  Rental: "Locação não encontrada",
  SignatureRequest: "Pedido de assinatura não encontrado",
  Signer: "Signatário não encontrado",
  StatementExport: "Exportação do extrato não encontrada",
  StatementExportFile: "Arquivo da exportação não encontrado",
  Supplier: "Fornecedor não encontrado",
  SupportTicket: "Atendimento não encontrado",
  Transfer: "Transferência não encontrada",
  User: "Usuário não encontrado",
  Vehicle: "Veículo não encontrado",
  VehicleType: "Tipo de veículo não encontrado",
};

/** The Portuguese message of a NotFoundError (by its code; unknown = generic). */
export function notFoundLabel(entity: string | undefined): string {
  return NOT_FOUND_LABELS[entity as NotFoundEntity] ?? "Registro não encontrado";
}
