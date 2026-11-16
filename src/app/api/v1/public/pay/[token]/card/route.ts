import { NextResponse } from "next/server";
import { z } from "zod";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { guardPublicRate } from "../../../public-dto";
import { toPublicPaymentDto } from "../public-pay-dto";

export const OPTIONS = preflight;

const digits = (v: string) => v.replace(/\D/g, "");

/**
 * As mensagens NUNCA repetem o valor digitado: este corpo leva o número do
 * cartão e o CVV, e nada dele pode ir para log, erro ou resposta.
 */
const cardSchema = z.object({
  installments: z.number().int().min(1).max(12),
  card: z.object({
    holderName: z.string().trim().min(3).max(100),
    number: z.string().transform(digits).pipe(z.string().min(13).max(19)),
    expiryMonth: z.string().transform(digits).pipe(z.string().regex(/^(0?[1-9]|1[0-2])$/)),
    expiryYear: z
      .string()
      .transform(digits)
      .pipe(z.string().regex(/^(\d{2}|\d{4})$/))
      .transform((y) => (y.length === 2 ? `20${y}` : y)),
    ccv: z.string().transform(digits).pipe(z.string().min(3).max(4)),
  }),
  holderInfo: z.object({
    name: z.string().trim().min(3).max(120),
    email: z.string().trim().toLowerCase().email(),
    cpfCnpj: z.string().transform(digits).pipe(z.string().regex(/^(\d{11}|\d{14})$/)),
    postalCode: z.string().transform(digits).pipe(z.string().length(8)),
    addressNumber: z.string().trim().min(1).max(20),
    phone: z.string().transform(digits).pipe(z.string().min(10).max(11)),
  }),
});

const FIELD_MESSAGES: Record<string, string> = {
  installments: "Escolha o número de parcelas",
  "card.holderName": "Informe o nome impresso no cartão",
  "card.number": "Número do cartão inválido",
  "card.expiryMonth": "Validade inválida",
  "card.expiryYear": "Validade inválida",
  "card.ccv": "Código de segurança inválido",
  "holderInfo.name": "Informe o nome do titular",
  "holderInfo.email": "E-mail inválido",
  "holderInfo.cpfCnpj": "CPF ou CNPJ inválido",
  "holderInfo.postalCode": "CEP inválido",
  "holderInfo.addressNumber": "Informe o número do endereço",
  "holderInfo.phone": "Telefone inválido",
};

/**
 * POST /api/v1/public/pay/:token/card {installments, card{holderName, number,
 * expiryMonth, expiryYear, ccv}, holderInfo{name, email, cpfCnpj, postalCode,
 * addressNumber, phone}} → o checkout já pago, ou 422 com o motivo da recusa.
 * O Asaas tokeniza e cobra na hora o total COM juros; nada do cartão é
 * gravado. Limite por IP (5/min) + o link trava depois de 5 recusas.
 */
export const POST = apiRoute<{ params: Promise<{ token: string }> }>(async (req, { params }) => {
  guardPublicRate(req, "public-pay-card", 5);
  const { token } = await params;
  const raw = await req.json().catch(() => null);
  const parsed = cardSchema.safeParse(raw);
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path.join(".");
      fields[key] = FIELD_MESSAGES[key] ?? "Campo inválido";
    }
    throw new ValidationError("Confira os dados do cartão", fields);
  }
  const remoteIp =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "0.0.0.0";
  const view = await container.paymentLinks.payWithCard(token, { ...parsed.data, remoteIp });
  return NextResponse.json(await toPublicPaymentDto(view));
});
