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
    counterparty: counterpartyFrom(
      t.detalhes,
      t.tipoOperacao === "C" || t.tipoOperacao === "D" ? t.tipoOperacao : null,
    ),
    parties: partiesFrom(t.detalhes),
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
  /** Chaves que casam com isto são puladas (o nosso lado da operação). */
  exclude: RegExp | null = null,
): string | null {
  for (const [key, value] of Object.entries(source)) {
    if (!pattern.test(key)) continue;
    if (exclude?.test(key)) continue;
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

/** Chaves do lado de QUEM PAGOU (o outro lado num crédito). */
const PAYER_NAME = ["nomePagador", "nomeOrigem", "nomeEmpresaPagador"];
const PAYER_DOC = ["cpfCnpjPagador", "cnpjCpfPagador", "documentoPagador"];
/** Chaves do lado de QUEM RECEBEU (o outro lado num débito: pix, TED, boleto). */
const PAYEE_NAME = [
  "nomeRecebedor",
  "nomeDestino",
  "nomeFavorecido",
  "nomeBeneficiario",
  "nomeCedente",
];
const PAYEE_DOC = [
  "cpfCnpjRecebedor",
  "cnpjCpfRecebedor",
  "documentoRecebedor",
  "cpfCnpjFavorecido",
  "cpfCnpjBeneficiario",
  "cnpjCpfBeneficiario",
  "documentoBeneficiario",
];
/** Campo de nome/documento que é do NOSSO lado na operação — nunca contraparte. */
const PAYER_KEY = /(pagador|origem)/i;
const PAYEE_KEY = /(recebedor|destino|favorecido|beneficiario|cedente)/i;

/**
 * Quem está do outro lado, a partir de `detalhes`.
 *
 * O `detalhes` traz OS DOIS lados (pagador e recebedor), e um deles somos nós:
 * num crédito o outro lado é o pagador; num débito, o recebedor. Ler sempre o
 * pagador primeiro punha a própria locadora como contraparte de toda saída.
 *
 * O objeto muda de forma por tipo de lançamento (pix, TED, boleto), e o nome
 * exato dos campos não está na doc pública — então lemos as chaves conhecidas
 * do lado certo primeiro e, se nenhuma aparecer, varremos por PADRÃO de nome,
 * pulando as chaves do nosso lado. Sem a operação (C/D), cai na ordem antiga.
 */
export function counterpartyFrom(
  detalhes: Record<string, unknown> | undefined,
  operation: "C" | "D" | null = null,
): BankCounterparty | null {
  if (!detalhes || typeof detalhes !== "object") return null;

  const ours = operation === "D" ? PAYER_KEY : operation === "C" ? PAYEE_KEY : null;
  const names =
    operation === "D" ? [...PAYEE_NAME, ...PAYER_NAME] : [...PAYER_NAME, ...PAYEE_NAME];
  const docs =
    operation === "D" ? [...PAYEE_DOC, ...PAYER_DOC] : [...PAYER_DOC, ...PAYEE_DOC];
  // Com a operação conhecida, as chaves do nosso lado não entram nem na lista.
  const theirs = (keys: string[]) => (ours ? keys.filter((k) => !ours.test(k)) : keys);

  const name =
    pickString(detalhes, theirs(names)) ??
    pickByPattern(detalhes, /^nome/i, ours);

  const document =
    pickString(detalhes, theirs(docs)) ??
    pickByPattern(detalhes, /(cpf|cnpj|documento)/i, ours);

  const endToEndId =
    pickString(detalhes, ["endToEndId", "endToEnd", "idEndToEnd"]) ??
    pickByPattern(detalhes, /endtoend/i);

  if (!name && !document && !endToEndId) return null;
  return { name, document, endToEndId };
}


/** CPF/CNPJ de pagador e recebedor, cada um só pelas chaves do seu lado. */
export function partiesFrom(
  detalhes: Record<string, unknown> | undefined,
): { payerDocument: string | null; payeeDocument: string | null } | null {
  if (!detalhes || typeof detalhes !== "object") return null;
  return {
    payerDocument: pickString(detalhes, PAYER_DOC),
    payeeDocument: pickString(detalhes, PAYEE_DOC),
  };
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
