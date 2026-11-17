import {
  anticipationPercent,
  type CardAnticipation,
  type CardFeeBand,
  type CardInstallmentOption,
} from "./payment-link.entity";

/** As taxas de cartão da conta como o provedor (Asaas) devolve, em %. */
export interface ProviderAccountFees {
  regular: {
    one: number;
    upToSix: number;
    upToTwelve: number;
    upToTwentyOne: number;
  };
  /** Percentuais promocionais (null = sem promoção). */
  discount: {
    one: number;
    upToSix: number;
    upToTwelve: number;
    upToTwentyOne: number;
  } | null;
  /** yyyy-mm-dd: até quando vale a promoção. */
  discountExpiration: string | null;
  /** Taxa fixa por cobrança (R$). */
  operationValue: number;
  /** Antecipação, % ao mês. */
  anticipation: CardAnticipation;
}

/** As taxas do provedor no formato da tela (faixas como as de Configurações). */
export interface ProviderCardFees {
  /** As que valem HOJE (com a promoção, se vigente). */
  bands: CardFeeBand[];
  /** As de tabela, sem promoção (o que vale depois dela). */
  regularBands: CardFeeBand[];
  /** yyyy-mm-dd da última data da promoção vigente; null = sem promoção. */
  promoUntil: string | null;
  anticipation: CardAnticipation;
}

const toBands = (
  p: ProviderAccountFees["regular"],
  fixed: number,
): CardFeeBand[] => [
  { from: 1, to: 1, percent: p.one, fixedPerInstallment: fixed },
  { from: 2, to: 6, percent: p.upToSix, fixedPerInstallment: fixed },
  { from: 7, to: 12, percent: p.upToTwelve, fixedPerInstallment: fixed },
  { from: 13, to: 21, percent: p.upToTwentyOne, fixedPerInstallment: fixed },
];

/**
 * Monta as faixas do provedor. A promoção vale até `discountExpiration`
 * (inclusive); `today` é o dia de calendário em Brasília (yyyy-mm-dd).
 */
export function providerCardFees(
  raw: ProviderAccountFees,
  today: string,
): ProviderCardFees {
  const regularBands = toBands(raw.regular, raw.operationValue);
  const promo =
    raw.discount && raw.discountExpiration && raw.discountExpiration >= today
      ? raw.discount
      : null;
  return {
    bands: promo ? toBands(promo, raw.operationValue) : regularBands,
    regularBands,
    promoUntil: promo ? raw.discountExpiration : null,
    anticipation: raw.anticipation,
  };
}

/**
 * Quanto a empresa recebe de um pagamento no cartão depois da taxa do
 * provedor (sem antecipação — essa só é cobrada se ela antecipar).
 */
export function receivedAfterProviderFees(
  total: number,
  installments: number,
  bands: readonly CardFeeBand[],
): number | null {
  const band = bands.find(
    (b) => installments >= b.from && installments <= b.to,
  );
  if (!band) return null;
  const fee =
    (total * band.percent) / 100 + band.fixedPerInstallment * installments;
  return Math.round((total - fee) * 100) / 100;
}

/** As opções do exemplo com o "você recebe" (null quando o provedor não respondeu). */
export function withReceived(
  options: CardInstallmentOption[],
  provider: ProviderCardFees | null,
): (CardInstallmentOption & {
  received: number | null;
  receivedAnticipating: number | null;
})[] {
  return options.map((o) => {
    const received = provider
      ? receivedAfterProviderFees(o.total, o.installments, provider.bands)
      : null;
    // Antecipando, o Asaas tira a antecipação dele (a taxa real, não a da tabela).
    const receivedAnticipating =
      provider && received != null
        ? Math.round(
            (received -
              (o.total *
                anticipationPercent(o.installments, provider.anticipation)) /
                100) *
              100,
          ) / 100
        : null;
    return { ...o, received, receivedAnticipating };
  });
}
