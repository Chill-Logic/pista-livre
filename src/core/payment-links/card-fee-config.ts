import { ValidationError } from "../shared/errors";
import { CARD_FEE_BANDS, type CardFeeBand } from "./payment-link.entity";

/** O Asaas parcela até 21× (Visa/Master; as demais bandeiras até 12×). */
export const MAX_CONFIGURABLE_INSTALLMENTS = 21;

/**
 * Valida a tabela de juros do cartão que a equipe edita em Configurações:
 * faixas contíguas começando em 1× (cada parcela cai em exatamente uma faixa),
 * percentuais e taxas fixas plausíveis. A última faixa define o máximo de
 * parcelas oferecido no link.
 */
export function parseCardFeeBands(input: unknown): CardFeeBand[] {
  if (!Array.isArray(input) || input.length === 0) {
    throw new ValidationError("Informe ao menos uma faixa de parcelas.");
  }
  const bands = input.map((raw, index) => {
    const row = (raw ?? {}) as Record<string, unknown>;
    const n = (key: string) => Number(row[key]);
    const band: CardFeeBand = {
      from: n("from"),
      to: n("to"),
      percent: Math.round(n("percent") * 100) / 100,
      fixedPerInstallment: Math.round(n("fixedPerInstallment") * 100) / 100,
    };
    const line = `Faixa ${index + 1}`;
    if (!Number.isInteger(band.from) || !Number.isInteger(band.to) || band.from < 1 || band.to < band.from) {
      throw new ValidationError(`${line}: parcelas "de" e "até" inválidas.`);
    }
    if (!Number.isFinite(band.percent) || band.percent < 0 || band.percent >= 30) {
      throw new ValidationError(`${line}: o percentual vai de 0% a 30%.`);
    }
    if (!Number.isFinite(band.fixedPerInstallment) || band.fixedPerInstallment < 0 || band.fixedPerInstallment > 10) {
      throw new ValidationError(`${line}: a taxa por parcela vai de R$ 0 a R$ 10.`);
    }
    return band;
  });
  bands.sort((a, b) => a.from - b.from);
  if (bands[0].from !== 1) throw new ValidationError("A primeira faixa começa em 1×.");
  for (let i = 1; i < bands.length; i += 1) {
    if (bands[i].from !== bands[i - 1].to + 1) {
      throw new ValidationError(
        `As faixas têm que se emendar: depois de ${bands[i - 1].to}× vem ${bands[i - 1].to + 1}×.`,
      );
    }
  }
  if (bands[bands.length - 1].to > MAX_CONFIGURABLE_INSTALLMENTS) {
    throw new ValidationError(`O Asaas parcela até ${MAX_CONFIGURABLE_INSTALLMENTS}×.`);
  }
  return bands;
}

/** A tabela guardada, ou a padrão (as taxas da Dalila) quando ninguém mudou. */
export function cardFeeBandsOrDefault(stored: unknown): readonly CardFeeBand[] {
  if (stored == null) return CARD_FEE_BANDS;
  try {
    return parseCardFeeBands(stored);
  } catch {
    return CARD_FEE_BANDS;
  }
}

/** Onde a tabela fica guardada (na empresa). */
export interface CardFeeConfigRepository {
  get(): Promise<unknown | null>;
  save(bands: CardFeeBand[] | null): Promise<void>;
}
