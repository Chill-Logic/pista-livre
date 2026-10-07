import type {
  BankCounterparty,
  BankTransaction,
} from "@/core/ports/bank-read.port";

/**
 * Leitura do extrato do Inter: o JSON cru vira `BankTransaction`. Separado do
 * provider de propósito — é a parte que pode errar sozinha (o formato de
 * `detalhes` muda por tipo de lançamento) e, fora do HTTP e do mTLS, ela pode
 * ser conferida com um payload na mão.
 */
/**
 * Uma transação como o Inter devolve. Os campos base são os mesmos nos dois
 * extratos; `detalhes` só existe no completo e MUDA de forma conforme
 * `tipoDetalhe` (PIX, TED, PAGAMENTO…), por isso é lido como dicionário solto.
 */
export interface RawInterTransaction {
  idTransacao?: string;
  dataEntrada?: string;
  dataTransacao?: string;
  tipoTransacao?: string;
  tipoOperacao?: string;
  valor?: number | string;
  titulo?: string;
  descricao?: string;
  detalhes?: Record<string, unknown>;
}

export function toBankTransaction(t: RawInterTransaction): BankTransaction {
  return {
    date: t.dataEntrada ?? t.dataTransacao ?? null,
    type: t.tipoTransacao ?? null,
    operation:
      t.tipoOperacao === "C" || t.tipoOperacao === "D" ? t.tipoOperacao : null,
    amount: toNumber(t.valor),
    title: t.titulo ?? null,
    description: t.descricao ?? null,
    transactionId: t.idTransacao ?? null,
    counterparty: counterpartyFrom(t.detalhes),
  };
}

/** O primeiro valor string não-vazio entre as chaves pedidas. */
function pickString(
  source: Record<string, unknown>,
  keys: string[],
): string | null {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

/** A primeira chave cujo NOME casa com o padrão (e cujo valor é string). */
function pickByPattern(
  source: Record<string, unknown>,
  pattern: RegExp,
): string | null {
  for (const [key, value] of Object.entries(source)) {
    if (!pattern.test(key)) continue;
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

/**
 * Quem está do outro lado, a partir de `detalhes`.
 *
 * O objeto muda de forma por tipo de lançamento (pix, TED, boleto), e o nome
 * exato dos campos não está na doc pública — então lemos as chaves conhecidas
 * primeiro e, se nenhuma aparecer, varremos por PADRÃO de nome. É de propósito:
 * é melhor pescar "nomeOrigem" que a gente não previu do que devolver null e
 * deixar o operador sem saber quem pagou.
 */
export function counterpartyFrom(
  detalhes: Record<string, unknown> | undefined,
): BankCounterparty | null {
  if (!detalhes || typeof detalhes !== "object") return null;

  const name =
    pickString(detalhes, [
      "nomePagador",
      "nomeRecebedor",
      "nomeOrigem",
      "nomeDestino",
      "nomeFavorecido",
      "nomeEmpresaPagador",
    ]) ?? pickByPattern(detalhes, /^nome/i);

  const document =
    pickString(detalhes, [
      "cpfCnpjPagador",
      "cpfCnpjRecebedor",
      "cnpjCpfPagador",
      "cnpjCpfRecebedor",
      "documentoPagador",
    ]) ?? pickByPattern(detalhes, /(cpf|cnpj|documento)/i);

  const endToEndId =
    pickString(detalhes, ["endToEndId", "endToEnd", "idEndToEnd"]) ??
    pickByPattern(detalhes, /endtoend/i);

  if (!name && !document && !endToEndId) return null;
  return { name, document, endToEndId };
}


/** Valor que pode vir número ou string ("1234.56"). */
function toNumber(v: number | string | undefined | null): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (typeof v === "string") {
    const n = Number(v.replace(",", "."));
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}
