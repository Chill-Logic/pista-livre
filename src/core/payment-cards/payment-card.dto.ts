import { z } from "zod";
import { PAYMENT_CARD_HOLDERS } from "./payment-card.entity";

export const paymentCardSchema = z
  .object({
    name: z.string().trim().min(1, "Nome é obrigatório").max(60, "Nome muito longo"),
    lastDigits: z
      .string()
      .trim()
      .nullable()
      .default(null)
      .transform((v) => v || null)
      .refine((v) => v === null || /^\d{4}$/.test(v), "Use os 4 últimos dígitos"),
    holderType: z.enum(PAYMENT_CARD_HOLDERS, {
      errorMap: () => ({ message: "Titular inválido" }),
    }),
    holderUserId: z
      .string()
      .trim()
      .nullable()
      .default(null)
      .transform((v) => v || null),
    foreignSurchargePercent: z.coerce
      .number({ invalid_type_error: "Percentual inválido" })
      .finite("Percentual inválido")
      .min(0, "Percentual inválido")
      .max(100, "Percentual inválido")
      .default(0),
    active: z.boolean().default(true),
  })
  .superRefine((c, ctx) => {
    if (c.holderType === "USER" && !c.holderUserId) {
      ctx.addIssue({ code: "custom", path: ["holderUserId"], message: "Escolha de quem é o cartão" });
    }
  })
  .transform((c) => ({
    ...c,
    holderUserId: c.holderType === "USER" ? c.holderUserId : null,
  }));

export type PaymentCardInput = z.input<typeof paymentCardSchema>;
export type PaymentCardValues = z.output<typeof paymentCardSchema>;
