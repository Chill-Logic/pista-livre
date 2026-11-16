import { formatBrPhone, isValidBrPhone } from "../shared/phone";
import { z } from "zod";
import { isValidCpf } from "../shared/cpf";
import { MAX_EMERGENCY_CONTACTS } from "./customer.entity";

/** Optional free text: trims, caps length, turns blank into null. */
const optText = (max = 120) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v && v.length ? v : null));

/** Optional calendar date: blank/absent becomes null, invalid fails validation. */
const optDate = (message: string) =>
  z
    .union([z.string(), z.date()])
    .optional()
    .nullable()
    .transform((v) =>
      v === null || v === undefined || v === "" ? null : new Date(v),
    )
    .refine(
      (v) => v === null || !Number.isNaN(v.getTime()),
      message,
    );

/**
 * Um contato de emergência. Tudo opcional, mas telefone e e-mail preenchidos
 * TÊM que ser válidos — é para lá que vai notificação (Asaas) e convite de
 * assinatura (Clicksign); errado ali é pior que vazio.
 */
export const emergencyContactSchema = z.object({
  name: optText(120),
  relation: optText(40),
  phone: optText(20).refine(
    (v) => v === null || [10, 11].includes(v.replace(/\D/g, "").length),
    "Telefone do contato de emergência inválido",
  ),
  email: optText(160)
    .transform((v) => (v ? v.toLowerCase() : null))
    .refine(
      (v) => v === null || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v),
      "E-mail do contato de emergência inválido",
    ),
});

/** A lista: linhas totalmente vazias somem (o "Adicionar" que ninguém preencheu). */
const emergencyContactsSchema = z
  .array(emergencyContactSchema)
  .optional()
  .transform((list) =>
    (list ?? []).filter((c) => c.name || c.relation || c.phone || c.email),
  )
  .refine(
    (list) => list.length <= MAX_EMERGENCY_CONTACTS,
    `Até ${MAX_EMERGENCY_CONTACTS} contatos de emergência`,
  );

// CNH fields are captured later, during the contract flow — not here.
export const createCustomerSchema = z.object({
  name: z.string().trim().min(1, "Nome é obrigatório").max(120),
  email: z.string().trim().toLowerCase().email("E-mail inválido"),
  // With or without the DDI (+55); must be a number that can exist (mobile
  // starts with 9). Stored as "(21) 98765-4321".
  phone: z
    .string()
    .trim()
    .refine(isValidBrPhone, "Telefone inválido: confira o DDD e o número (celular começa com 9)")
    .transform(formatBrPhone),
  document: z
    .string({ required_error: "CPF é obrigatório" })
    .trim()
    .refine(isValidCpf, "CPF inválido"),
  nationality: optText(60),
  maritalStatus: optText(40),
  profession: optText(80),
  birthDate: optDate("Data de nascimento inválida").refine(
    (v) => v === null || (v.getTime() <= Date.now() && v.getUTCFullYear() >= 1900),
    "Data de nascimento inválida",
  ),
  rg: optText(40),
  // Contatos de emergência (lista; ver emergencyContactSchema).
  emergencyContacts: emergencyContactsSchema,
  addressLine: optText(200),
  addressNumber: optText(20),
  neighborhood: optText(120),
  complement: optText(120),
  city: optText(80),
  state: optText(40),
  zip: optText(12),
});

// CNH is captured during the contract flow and persisted on the customer.
export const updateCnhSchema = z.object({
  driverLicense: z
    .string()
    .trim()
    .min(1, "Número da CNH é obrigatório")
    .max(40),
  driverLicenseIssuedAt: z.coerce.date({
    invalid_type_error: "Data de emissão inválida",
  }),
  driverLicenseValidUntil: z.coerce.date({
    invalid_type_error: "Data de validade inválida",
  }),
});

export type UpdateCnhInput = z.infer<typeof updateCnhSchema>;

export const listCustomersSchema = z.object({
  search: z.string().trim().max(80).optional(),
  // Reais (padrão) esconde clientes de teste; Teste mostra só eles; Todos, ambos.
  testFilter: z.enum(["all", "real", "test"]).optional(),
  // Cadastro x cliente efetivado. Padrão "all": o cadastro recém-criado precisa
  // aparecer pra quem vai tocar o negócio (o badge diz o que ele é).
  statusFilter: z.enum(["all", "active", "prospect"]).optional(),
  // App: "pwa" = já usou o app instalado ou clicou em "Instalar"; "browser" =
  // nenhum dos dois. Ausente = todos.
  appFilter: z.enum(["pwa", "browser"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

// `input` (not `infer`): the caller hands raw form values (strings, blanks) and
// the schema is what turns them into the parsed shape (nulls, Date).
export type CreateCustomerInput = z.input<typeof createCustomerSchema>;
export type ListCustomersInput = z.infer<typeof listCustomersSchema>;
