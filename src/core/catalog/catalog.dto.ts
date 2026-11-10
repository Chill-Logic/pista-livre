import { z } from "zod";

const currentYear = () => new Date().getUTCFullYear();

/** Create/update a catalogue item (the picture by upload goes apart). */
export const catalogItemSchema = z.object({
  /** An existing model… */
  modelId: z
    .string()
    .trim()
    .nullish()
    .transform((v) => (v ? v : null)),
  /** …or brand + model by name (created when new, like the vehicle form did). */
  brand: z.string().trim().max(80).default(""),
  model: z.string().trim().max(80).default(""),
  year: z.coerce
    .number({ invalid_type_error: "Informe o ano" })
    .int("Ano inválido")
    .min(1950, "Ano inválido")
    .refine((year) => year <= currentYear() + 2, "Ano inválido"),
  description: z
    .string()
    .trim()
    .max(600)
    .nullish()
    .transform((v) => (v ? v : null)),
  imageUrl: z
    .string()
    .trim()
    .max(2000)
    .nullish()
    .transform((v) => (v ? v : null))
    .refine((v) => !v || /^https:\/\/\S+$/i.test(v), "Use um link https da imagem"),
  active: z.boolean().default(true),
  sortOrder: z.coerce.number().int().min(0).max(9999).default(0),
});

/** A colour of the item (the picture by upload goes apart). */
export const catalogVariantSchema = z.object({
  color: z.string().trim().min(1, "Informe a cor").max(40),
  swatch: z
    .string()
    .trim()
    .nullish()
    .transform((v) => (v ? v.toLowerCase() : null))
    .refine((v) => !v || /^#[0-9a-f]{6}$/.test(v), "Cor inválida"),
  imageUrl: z
    .string()
    .trim()
    .max(2000)
    .nullish()
    .transform((v) => (v ? v : null))
    .refine((v) => !v || /^https:\/\/\S+$/i.test(v), "Use um link https da imagem"),
});

export type CatalogVariantInput = z.input<typeof catalogVariantSchema>;
export type CatalogVariantData = z.output<typeof catalogVariantSchema>;

export type CatalogItemInput = z.input<typeof catalogItemSchema>;
/** What is stored: the model already resolved. */
export type CatalogItemData = Omit<z.output<typeof catalogItemSchema>, "brand" | "model"> & {
  modelId: string;
};
