import { sanitizeFilename } from "../documents/document.entity";

/**
 * Nome dos PDFs que o sistema gera. Antes saía `contrato-2026-09-29.pdf` para
 * TODO mundo: numa pasta de downloads (ou num anexo de e-mail) ninguém sabia de
 * quem era qual, e dois contratos do mesmo dia colidiam em "(1)", "(2)".
 *
 * O nome carrega o que identifica o documento na hora de arquivar: quem, qual
 * locação e quando — com hora, que é o que separa dois arquivos do mesmo dia.
 */

/** Data e hora em Brasília, no formato `2026-09-29_1708`. */
function stamp(now: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const at = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${at("year")}-${at("month")}-${at("day")}_${at("hour")}${at("minute")}`;
}

/** Junta os pedaços que existem e sanitiza (o nome vem de dado do usuário). */
function build(parts: (string | null | undefined)[], kind: string): string {
  const head = parts
    .map((p) => p?.trim())
    .filter((p): p is string => Boolean(p))
    .join("-");
  return sanitizeFilename(`${head}-${kind}`, "x.pdf");
}

/** `LOC-ABC123-Fulano de Tal · 000.000.000-00-contrato-2026-09-29_1708.pdf` */
export function contractFileName(input: {
  rentalCode: string;
  customerName: string;
  customerDocument?: string | null;
  now?: Date;
}): string {
  const who = input.customerDocument
    ? `${input.customerName} · ${input.customerDocument}`
    : input.customerName;
  return build(
    [input.rentalCode, who],
    `contrato-${stamp(input.now ?? new Date())}`,
  );
}

/**
 * `Fulano de Tal-proposta-2026-09-29_1708.pdf` — sem código de locação (a
 * proposta vem antes dela) e sem CPF (a proposta não coleta documento; quem
 * responde por isso é o cadastro, que só existe na efetivação).
 */
export function proposalFileName(input: {
  recipientName: string;
  now?: Date;
}): string {
  return build(
    [input.recipientName],
    `proposta-${stamp(input.now ?? new Date())}`,
  );
}
