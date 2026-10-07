import { z } from "zod";
import {
  DEBT_INTEREST_BASES,
  DEBT_KINDS,
  DEBT_INTEREST_MODES,
  DEBT_INTEREST_PERIODS,
  DEBT_LENDER_TYPES,
} from "./debt.entity";

const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v && v.length ? v : null));

const optId = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((v) => (v && v.length ? v : null));

/** Um credor informado pelo formulário: o tipo + o id de quem já está na base
 *  (ou, para credor de fora, o nome livre). O NOME dos demais vem do cadastro. */
export const debtLenderSchema = z.object({
  type: z.enum(DEBT_LENDER_TYPES, {
    errorMap: () => ({ message: "Escolha de quem é o empréstimo" }),
  }),
  customerId: optId,
  supplierId: optId,
  userId: optId,
  name: optText(160),
});

export type DebtLenderInput = z.input<typeof debtLenderSchema>;

export const debtSchema = z.object({
  // Natureza (rótulo), dono (atribuição) e peso na conta são TRÊS campos
  // separados: nenhum é inferido do outro.
  kind: z
    .enum(DEBT_KINDS, {
      errorMap: () => ({ message: "Natureza do débito inválida" }),
    })
    .default("LOAN"),
  vehicleId: optId,
  countsAsCost: z.boolean().default(false),
  lenders: z
    .array(debtLenderSchema)
    .min(1, "Informe ao menos um credor")
    .max(10, "No máximo 10 credores por empréstimo"),
  principal: z.coerce
    .number()
    .positive("Informe quanto foi emprestado")
    .max(99_999_999, "Valor acima do limite"),
  // Juros simples sobre o valor original. Opcional (a maioria dos empréstimos
  // entre conhecidos não tem) e limitado pelo DECIMAL(5,2) da coluna.
  interestPercent: z
    .union([z.coerce.number(), z.literal("")])
    .optional()
    .nullable()
    .transform((v) => (v === "" || v == null ? null : Number(v)))
    .refine((v) => v == null || (v >= 0 && v <= 999.99), {
      message: "Juros inválidos",
    }),
  // `invalid_type_error` não cobre um Date inválido (zod usa `invalid_date`),
  // por isso o refine — senão a mensagem sairia em inglês.
  // Como ler o %: uma vez só (default, compatível com o que já existia), ao mês
  // ou ao ano; e se acumula simples ou composto.
  interestPeriod: z
    .enum(DEBT_INTEREST_PERIODS, {
      errorMap: () => ({ message: "Periodicidade dos juros inválida" }),
    })
    .default("TOTAL"),
  interestMode: z
    .enum(DEBT_INTEREST_MODES, {
      errorMap: () => ({ message: "Tipo de juros inválido" }),
    })
    .default("SIMPLE"),
  interestBase: z
    .enum(DEBT_INTEREST_BASES, {
      errorMap: () => ({ message: "Base dos juros inválida" }),
    })
    .default("PRINCIPAL"),
  borrowedAt: z.coerce
    .date({ invalid_type_error: "Informe a data do empréstimo" })
    .refine((d) => !Number.isNaN(d.getTime()), "Informe a data do empréstimo"),
  dueDate: z
    .union([z.coerce.date(), z.literal("")])
    .optional()
    .nullable()
    .transform((v) => (v === "" || v == null ? null : (v as Date)))
    .refine((d) => d == null || !Number.isNaN(d.getTime()), "Data inválida"),
  // 1 = à vista. O plano é derivado; aqui só entra o combinado.
  installments: z.coerce
    .number()
    .int("Número de parcelas inválido")
    .min(1, "No mínimo 1 parcela")
    .max(360, "No máximo 360 parcelas")
    .default(1),
  notes: optText(2000),
});

export type DebtInput = z.input<typeof debtSchema>;

const money0 = (label: string) =>
  z.coerce
    .number()
    .min(0, label)
    .max(99_999_999, "Valor acima do limite")
    .default(0);

export const debtPaymentSchema = z.object({
  debtId: z.string().min(1, "Dívida é obrigatória"),
  amount: z.coerce
    .number()
    .positive("Informe quanto foi pago")
    .max(99_999_999, "Valor acima do limite"),
  // Parte do `amount` que foi multa/juros: sai do caixa e não abate a dívida.
  surcharge: money0("Multa/juros inválidos"),
  // Abate a dívida sem sair do caixa.
  discount: money0("Desconto inválido"),
  // Código do boleto como o operador colou — o serviço normaliza para os 44
  // dígitos antes de guardar e de procurar repetido.
  barcode: optText(120),
  paidAt: z.coerce
    .date({ invalid_type_error: "Informe a data do pagamento" })
    .refine((d) => !Number.isNaN(d.getTime()), "Informe a data do pagamento"),
  notes: optText(500),
});

export type DebtPaymentInput = z.input<typeof debtPaymentSchema>;
