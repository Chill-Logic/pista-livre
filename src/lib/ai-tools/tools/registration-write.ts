import { z } from "zod";
import { type CreateCustomerInput, createCustomerSchema, updateCnhSchema } from "@/core/customers/customer.dto";
import type { Customer, EmergencyContact } from "@/core/customers/customer.entity";
import { MARITAL_STATUSES, MAX_EMERGENCY_CONTACTS } from "@/core/customers/customer.entity";
import { createRentalSchema } from "@/core/rentals/rental.dto";
import { ValidationError } from "@/core/shared/errors";
import { RATE_PERIODS } from "@/core/vehicles/vehicle.entity";
import { CAUTION_TYPES, PAYMENT_METHODS } from "@/core/rentals/rental.entity";
import { env } from "@/infra/config/env";
import { container } from "@/infra/container";
import { fieldCipher } from "@/infra/crypto/field-cipher";
import { prisma } from "@/infra/db/prisma";
import { type AiTool, VEHICLE_INCLUDE, parse, vehicleLabel } from "../shared";

/** Kinds a customer document can be filed as (DocumentCategory slugs of CUSTOMER). */
const DOC_KINDS = ["cnh", "rg", "cpf", "comprovante-de-residencia", "selfie", "outro"] as const;
const DOC_KIND_LABEL: Record<(typeof DOC_KINDS)[number], string> = {
  cnh: "CNH",
  rg: "RG",
  cpf: "CPF",
  "comprovante-de-residencia": "Comprovante de residência",
  selfie: "Selfie",
  outro: "Outro",
};
const RATE_PERIOD_LABEL: Record<string, string> = {
  DAILY: "por dia",
  WEEKLY: "por semana",
  MONTHLY: "por mês",
  YEARLY: "por ano",
};
const CAUTION_LABEL: Record<string, string> = {
  FIXED: "valor fixo",
  WEEKLY: "semanal",
  INSTALLMENTS: "entrada + parcelas",
};
const WEEKDAYS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

/** "solteiro", "Solteira", "casado(a)" → the form's option ("Solteiro(a)"); unknown → as said. */
function maritalStatusOf(value: string | undefined): string | undefined {
  if (!value?.trim()) return undefined;
  const plain = (s: string) =>
    s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\(a\)|[^a-z ]/g, "").trim();
  const said = plain(value);
  return (
    MARITAL_STATUSES.find((status) => {
      const option = plain(status);
      return said === option || said.startsWith(option.slice(0, -1)) || option.startsWith(said);
    }) ?? value.trim()
  );
}

/** Before or after the cycle: how the person says it → the rental's code. */
const TIMINGS = { fim_do_ciclo: "CYCLE_END", inicio_do_ciclo: "CYCLE_START" } as const;

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use AAAA-MM-DD");
const origins = z.record(z.string().trim().max(160)).optional();
const attachmentsInput = z
  .array(z.object({ anexo_id: z.string().trim().min(1).max(60), tipo: z.enum(DOC_KINDS) }))
  .max(10)
  .optional();

const newCustomer = z.object({
  nome: z.string(),
  cpf: z.string(),
  email: z.string(),
  telefone: z.string(),
  rg: z.string().optional(),
  data_nascimento: isoDay.optional(),
  estado_civil: z.string().optional(),
  profissao: z.string().optional(),
  endereco: z
    .object({
      logradouro: z.string().optional(),
      numero: z.string().optional(),
      bairro: z.string().optional(),
      complemento: z.string().optional(),
      cidade: z.string().optional(),
      uf: z.string().optional(),
      cep: z.string().optional(),
    })
    .optional(),
  cnh: z.object({ numero: z.string(), emissao: isoDay, validade: isoDay }).optional(),
  anexos: attachmentsInput,
  origens: origins,
});

const cnhInput = z.object({ numero: z.string(), emissao: isoDay, validade: isoDay });
const attachToCustomer = z.object({
  cliente_id: z.string().trim().min(1).max(60),
  anexos: z.array(z.object({ anexo_id: z.string().trim().min(1).max(60), tipo: z.enum(DOC_KINDS) })).min(1).max(10),
  cnh: cnhInput.optional(),
  dados: z
    .object({
      rg: z.string().trim().max(40).optional(),
      data_nascimento: isoDay.optional(),
      estado_civil: z.string().trim().max(40).optional(),
      profissao: z.string().trim().max(80).optional(),
      endereco: z
        .object({
          logradouro: z.string().optional(),
          numero: z.string().optional(),
          bairro: z.string().optional(),
          complemento: z.string().optional(),
          cidade: z.string().optional(),
          uf: z.string().optional(),
          cep: z.string().optional(),
        })
        .optional(),
    })
    .optional(),
});

type FieldChange = [field: keyof CreateCustomerInput, label: string, value: string];

/** What a document changes on the record: the form's field, its label, the new value. */
function documentChanges(dados: z.infer<typeof attachToCustomer>["dados"]): FieldChange[] {
  const e = dados?.endereco;
  const entries: [keyof CreateCustomerInput, string, string | undefined][] = [
    ["rg", "RG", dados?.rg],
    ["birthDate", "Nascimento", dados?.data_nascimento],
    ["maritalStatus", "Estado civil", maritalStatusOf(dados?.estado_civil)],
    ["profession", "Profissão", dados?.profissao],
    ["zip", "CEP", e?.cep],
    ["addressLine", "Logradouro", e?.logradouro],
    ["addressNumber", "Número", e?.numero],
    ["complement", "Complemento", e?.complemento],
    ["neighborhood", "Bairro", e?.bairro],
    ["city", "Cidade", e?.cidade],
    ["state", "UF", e?.uf],
  ];
  return entries.flatMap(([field, label, value]) => (value?.trim() ? [[field, label, value.trim()] as FieldChange] : []));
}

/** The record as the form would save it (every field), with the document's changes on top. */
function mergedCustomer(customer: Customer, changes: FieldChange[]): CreateCustomerInput {
  // Blank = undefined (the schema takes optional strings, not null).
  const current = {
    name: customer.name,
    email: customer.email,
    phone: customer.phone,
    document: customer.document,
    nationality: customer.nationality ?? undefined,
    maritalStatus: customer.maritalStatus ?? undefined,
    profession: customer.profession ?? undefined,
    birthDate: customer.birthDate ? customer.birthDate.toISOString().slice(0, 10) : undefined,
    rg: customer.rg ?? undefined,
    emergencyContacts: customer.emergencyContacts.map((c) => ({
      name: c.name ?? undefined,
      relation: c.relation ?? undefined,
      phone: c.phone ?? undefined,
      email: c.email ?? undefined,
    })),
    addressLine: customer.addressLine ?? undefined,
    addressNumber: customer.addressNumber ?? undefined,
    neighborhood: customer.neighborhood ?? undefined,
    complement: customer.complement ?? undefined,
    city: customer.city ?? undefined,
    state: customer.state ?? undefined,
    zip: customer.zip ?? undefined,
  };
  return { ...current, ...Object.fromEntries(changes.map(([field, , value]) => [field, value])) } as CreateCustomerInput;
}

/** A record value as shown in the confirmation ("vazio" when blank). */
function shownValue(customer: Customer, field: keyof CreateCustomerInput): string {
  const value = customer[field as keyof Customer];
  if (value instanceof Date) return day(value.toISOString().slice(0, 10));
  return value ? String(value) : "vazio";
}
const newValue = ([field, , value]: FieldChange) => (field === "birthDate" ? day(value) : value);
const sameText = (a: string, b: string) =>
  a.replace(/\W/g, "").toLowerCase() === b.replace(/\W/g, "").toLowerCase();

/** The CNH as the customer form stores it (checked before proposing). */
function cnhData(cnh: z.infer<typeof cnhInput>) {
  const parsed = updateCnhSchema.safeParse({
    driverLicense: cnh.numero,
    driverLicenseIssuedAt: cnh.emissao,
    driverLicenseValidUntil: cnh.validade,
  });
  if (!parsed.success) throw new ValidationError(parsed.error.issues.map((i) => i.message).join("; "));
  return parsed.data;
}

const newRental = z.object({
  cliente_id: z.string().trim().min(1).max(60),
  veiculo: z.string().trim().min(1).max(60),
  inicio: isoDay,
  fim: isoDay.optional(),
  valor: z.coerce.number().positive("valor do aluguel maior que zero"),
  periodicidade: z.enum(RATE_PERIODS),
  forma_pagamento: z.enum(PAYMENT_METHODS).optional(),
  dia_cobranca: z.coerce.number().int().min(0).max(6).optional(),
  vencimento: z.enum(["fim_do_ciclo", "inicio_do_ciclo"]).optional(),
  caucao: z
    .object({
      tipo: z.enum(CAUTION_TYPES),
      total: z.coerce.number().positive().optional(),
      valor_parcela: z.coerce.number().positive().optional(),
      dia: z.coerce.number().int().min(0).max(6).optional(),
    })
    .optional(),
  observacoes: z.string().trim().max(2000).optional(),
  origens: origins,
});

/** "De onde veio cada dado" (teaches the person on the form): the tool's field → the form's field. */
const CUSTOMER_FIELD: Record<string, string> = {
  nome: "name",
  cpf: "document",
  email: "email",
  telefone: "phone",
  rg: "rg",
  data_nascimento: "birthDate",
  estado_civil: "maritalStatus",
  profissao: "profession",
  cep: "zip",
  logradouro: "addressLine",
  numero: "addressNumber",
  bairro: "neighborhood",
  complemento: "complement",
  cidade: "city",
  uf: "state",
  cnh: "license",
};
const RENTAL_FIELD: Record<string, string> = {
  cliente_id: "customerId",
  veiculo: "vehicleId",
  inicio: "startDate",
  fim: "endDate",
  valor: "rate",
  periodicidade: "ratePeriod",
  forma_pagamento: "paymentMethod",
  dia_cobranca: "paymentWeekday",
  vencimento: "rentBillingTiming",
  caucao: "cautionType",
  observacoes: "notes",
};
const mapOrigins = (given: Record<string, string> | undefined, fields: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(given ?? {}).flatMap(([key, value]) => {
      const field = fields[key.replace(/^endereco\./, "")];
      return field && value ? [[field, value]] : [];
    }),
  );
const ORIGINS_SCHEMA = (fields: string) => ({
  type: "object",
  description: `De onde veio cada dado, para ensinar a pessoa quando ela preencher pela tela: chave = campo (${fields}), valor = a origem em poucas palavras ("da CNH anexada", "da ficha da locação", "você disse no chat", "do plano Fidelidade").`,
  additionalProperties: { type: "string" },
});

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const maskCpf = (cpf: string) => {
  const d = cpf.replace(/\D/g, "");
  // Bullets, not asterisks: the chat renders markdown (** would turn bold).
  return d.length === 11 ? `•••.${d.slice(3, 6)}.${d.slice(6, 9)}-••` : "•••";
};
const day = (iso: string) => iso.split("-").reverse().join("/");
const gestao = (path: string) => `${env.SPA_GESTAO_URL.replace(/\/$/, "")}/gestao/${path}`;

/** The attachments exist, are images/PDFs sent to the AI, and still unfiled. */
async function checkAttachments(items: { anexo_id: string; tipo: (typeof DOC_KINDS)[number] }[] | undefined) {
  if (!items?.length) return [];
  const docs = await prisma.document.findMany({ where: { id: { in: items.map((a) => a.anexo_id) } } });
  return items.map((item) => {
    const doc = docs.find((d) => d.id === item.anexo_id);
    if (!doc) throw new ValidationError(`Anexo ${item.anexo_id} não encontrado: use o anexo_id que veio com o arquivo.`);
    if (doc.ownerType !== "AI_ATTACHMENT") {
      throw new ValidationError(`O anexo "${doc.filename}" já foi guardado em outro cadastro.`);
    }
    return { id: doc.id, filename: doc.filename, kind: item.tipo };
  });
}

/** Files the chat's attachments under the customer, each in its category. */
async function fileUnderCustomer(customerId: string, files: { id: string; kind: string }[]) {
  if (!files.length) return 0;
  const categories = await prisma.documentCategory.findMany({ where: { ownerType: "CUSTOMER" } });
  let moved = 0;
  for (const file of files) {
    const categoryId = categories.find((c) => c.slug === file.kind)?.id ?? null;
    const { count } = await prisma.document.updateMany({
      where: { id: file.id, ownerType: "AI_ATTACHMENT" },
      data: { ownerType: "CUSTOMER", ownerId: customerId, categoryId },
    });
    moved += count;
  }
  return moved;
}

const CONFIRM_NOTE =
  "Não grava na hora: devolve uma prévia, e a ação só acontece depois que a pessoa confirmar.";

/**
 * Registration from documents (chat + MCP): a customer (with the CNH and the
 * attached files), files for an existing customer, and a rental as a DRAFT
 * (no charge, no vehicle taken). Always confirmed by the person. The contract
 * comes next (abrir_rascunho_contrato); generating and sending it stay human.
 */
const contactFields = {
  nome: z.string().trim().max(120).optional(),
  vinculo: z.string().trim().max(40).optional(),
  telefone: z.string().trim().max(20).optional(),
  email: z.string().trim().max(160).optional(),
};
const emergencyContactsInput = z.object({
  cliente_id: z.string().trim().min(1).max(60),
  adicionar: z.array(z.object(contactFields)).max(MAX_EMERGENCY_CONTACTS).optional(),
  corrigir: z.array(z.object({ posicao: z.number().int().min(1), ...contactFields })).optional(),
  remover: z.array(z.number().int().min(1)).optional(),
});

/** A lista depois das mudanças pedidas (posições contam da lista ATUAL, 1 = o primeiro). */
function applyContactChanges(
  current: EmergencyContact[],
  changes: z.infer<typeof emergencyContactsInput>,
): EmergencyContact[] {
  const at = (pos: number) => {
    if (pos > current.length) {
      throw new ValidationError(`Não há contato na posição ${pos}: o cliente tem ${current.length}.`);
    }
    return pos - 1;
  };
  const list = current.map((c) => ({ ...c }));
  for (const fix of changes.corrigir ?? []) {
    const c = list[at(fix.posicao)];
    if (fix.nome !== undefined) c.name = fix.nome || null;
    if (fix.vinculo !== undefined) c.relation = fix.vinculo || null;
    if (fix.telefone !== undefined) c.phone = fix.telefone || null;
    if (fix.email !== undefined) c.email = fix.email || null;
  }
  const removed = new Set((changes.remover ?? []).map(at));
  const kept = list.filter((_, i) => !removed.has(i));
  const added = (changes.adicionar ?? []).map((c) => ({
    name: c.nome || null,
    relation: c.vinculo || null,
    phone: c.telefone || null,
    email: c.email || null,
  }));
  if (!changes.adicionar?.length && !changes.corrigir?.length && !changes.remover?.length) {
    throw new ValidationError("Diga o que fazer: adicionar, corrigir ou remover contatos.");
  }
  return [...kept, ...added];
}

/** Para o schema do cadastro (texto ou ausente, nunca null). */
const contactInput = (c: EmergencyContact) => ({
  name: c.name ?? undefined,
  relation: c.relation ?? undefined,
  phone: c.phone ?? undefined,
  email: c.email ?? undefined,
});
const contactLine = (c: EmergencyContact) =>
  [c.name ?? "(sem nome)", c.relation ? `(${c.relation})` : null, c.phone, c.email].filter(Boolean).join(" · ");

export const REGISTRATION_WRITE_TOOLS: AiTool[] = [
  {
    name: "cadastrar_cliente",
    title: "Cadastrar cliente",
    description: `Cadastra um cliente (locatário) com os dados lidos dos documentos ou informados pela pessoa, a CNH (número, emissão e validade) e guarda os anexos do chat no cadastro dele (anexo_id + tipo). Antes, confira com buscar_clientes se ele já existe. Obrigatórios: nome, CPF, e-mail e telefone com DDD — se faltar, pergunte. Datas em AAAA-MM-DD. O cliente NÃO é enviado ao Asaas aqui (acontece quando a equipe emitir a primeira cobrança ou editar o cadastro). ${CONFIRM_NOTE}`,
    kind: "write",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        nome: { type: "string" },
        cpf: { type: "string", description: "Só os dígitos ou formatado" },
        email: { type: "string" },
        telefone: { type: "string", description: "Com DDD" },
        rg: { type: "string" },
        data_nascimento: { type: "string", description: "AAAA-MM-DD" },
        estado_civil: { type: "string", enum: [...MARITAL_STATUSES] },
        profissao: { type: "string" },
        endereco: {
          type: "object",
          properties: {
            logradouro: { type: "string" },
            numero: { type: "string" },
            bairro: { type: "string" },
            complemento: { type: "string" },
            cidade: { type: "string" },
            uf: { type: "string" },
            cep: { type: "string" },
          },
        },
        cnh: {
          type: "object",
          properties: {
            numero: { type: "string", description: "Nº de registro da CNH" },
            emissao: { type: "string", description: "AAAA-MM-DD" },
            validade: { type: "string", description: "AAAA-MM-DD" },
          },
          required: ["numero", "emissao", "validade"],
        },
        origens: ORIGINS_SCHEMA("nome, cpf, email, telefone, rg, data_nascimento, cep, logradouro, numero, bairro, cidade, uf, cnh"),
        anexos: {
          type: "array",
          description: "Arquivos do chat a guardar no cadastro",
          items: {
            type: "object",
            properties: {
              anexo_id: { type: "string" },
              tipo: { type: "string", enum: [...DOC_KINDS] },
            },
            required: ["anexo_id", "tipo"],
          },
        },
      },
      required: ["nome", "cpf", "email", "telefone"],
    },
    async prepare(input) {
      const data = parse(newCustomer, input);
      const customerInput = {
        name: data.nome,
        document: data.cpf,
        email: data.email,
        phone: data.telefone,
        rg: data.rg,
        birthDate: data.data_nascimento,
        maritalStatus: maritalStatusOf(data.estado_civil),
        profession: data.profissao,
        nationality: "Brasileiro(a)",
        addressLine: data.endereco?.logradouro,
        addressNumber: data.endereco?.numero,
        neighborhood: data.endereco?.bairro,
        complement: data.endereco?.complemento,
        city: data.endereco?.cidade,
        state: data.endereco?.uf,
        zip: data.endereco?.cep,
      };
      const parsed = createCustomerSchema.safeParse(customerInput);
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues.map((i) => i.message).join("; "));
      }
      const customer = parsed.data;
      const digits = customer.document.replace(/\D/g, "");
      const existing = await prisma.customer.findFirst({
        where: { OR: [{ documentHash: fieldCipher.blindIndex(digits) }, { email: customer.email }] },
        select: { id: true, name: true },
      });
      if (existing) {
        throw new ValidationError(
          `Já existe um cliente com este CPF ou e-mail: ${existing.name} (id ${existing.id}). Use esse cadastro (e anexar_documentos_ao_cliente para guardar os arquivos).`,
        );
      }
      if (data.cnh) {
        const c = updateCnhSchema.safeParse({
          driverLicense: data.cnh.numero,
          driverLicenseIssuedAt: data.cnh.emissao,
          driverLicenseValidUntil: data.cnh.validade,
        });
        if (!c.success) throw new ValidationError(c.error.issues.map((i) => i.message).join("; "));
      }
      const files = await checkAttachments(data.anexos);
      const address = [
        customer.addressLine,
        customer.addressNumber,
        customer.neighborhood,
        customer.city && customer.state ? `${customer.city}/${customer.state}` : customer.city,
        customer.zip,
      ]
        .filter(Boolean)
        .join(", ");
      return {
        summary: `Cadastrar o cliente ${customer.name} (CPF ${maskCpf(digits)})${files.length ? `, com ${files.length} documento(s)` : ""}`,
        details: {
          Nome: customer.name,
          CPF: maskCpf(digits),
          "E-mail": customer.email,
          Telefone: customer.phone,
          RG: customer.rg,
          Nascimento: data.data_nascimento ? day(data.data_nascimento) : null,
          Endereço: address || null,
          CNH: data.cnh ? `${data.cnh.numero} · validade ${day(data.cnh.validade)}` : null,
          Documentos: files.length ? files.map((f) => `${DOC_KIND_LABEL[f.kind]} (${f.filename})`).join(", ") : null,
        },
        // The input as typed (the service validates again on create); JSON-safe.
        payload: { customer: customerInput, cnh: data.cnh ?? null, files },
        form: {
          kind: "customer",
          values: { ...customerInput, license: data.cnh ?? null, files: files.length },
          origins: mapOrigins(data.origens, CUSTOMER_FIELD),
        },
      };
    },
    async execute(payload) {
      const { customer, cnh, files } = payload as {
        customer: z.input<typeof createCustomerSchema>;
        cnh: { numero: string; emissao: string; validade: string } | null;
        files: { id: string; kind: string }[];
      };
      const created = await container.customers.create(customer);
      if (cnh) {
        await container.customers.updateCnh(
          created.id,
          updateCnhSchema.parse({
            driverLicense: cnh.numero,
            driverLicenseIssuedAt: cnh.emissao,
            driverLicenseValidUntil: cnh.validade,
          }),
        );
      }
      const filed = await fileUnderCustomer(created.id, files);
      return {
        cliente_id: created.id,
        nome: created.name,
        documentos_guardados: filed,
        link: gestao(`clientes/${created.id}`),
        proximo_passo: "Para a locação: criar_locacao_rascunho com este cliente_id.",
      };
    },
    // Saved through the customer form: the CNH and the files are still to do.
    async fulfill(payload, customerId) {
      const { cnh, files } = payload as {
        cnh: { numero: string; emissao: string; validade: string } | null;
        files: { id: string; kind: string }[];
      };
      const customer = await prisma.customer.findUnique({ where: { id: customerId }, select: { id: true, name: true } });
      if (!customer) throw new ValidationError("Cliente não encontrado.");
      if (cnh) {
        await container.customers.updateCnh(
          customer.id,
          updateCnhSchema.parse({
            driverLicense: cnh.numero,
            driverLicenseIssuedAt: cnh.emissao,
            driverLicenseValidUntil: cnh.validade,
          }),
        );
      }
      const filed = await fileUnderCustomer(customer.id, files);
      return {
        cliente_id: customer.id,
        nome: customer.name,
        documentos_guardados: filed,
        cnh_salva: Boolean(cnh),
        proximo_passo: "Para a locação: criar_locacao_rascunho com este cliente_id.",
      };
    },
  },
  {
    name: "anexar_documentos_ao_cliente",
    title: "Guardar documentos no cliente",
    description: `Guarda arquivos enviados no chat (anexo_id + tipo) no cadastro de um cliente que já existe ("essa é a CNH do Fulano": busque o cliente com buscar_clientes). Se um anexo for a CNH, leia e passe também \`cnh\` (número de registro, emissão e validade, exatamente como impressos): o cadastro do cliente passa a ter essa CNH, que libera o contrato. Dos outros documentos, passe em \`dados\` o que eles trazem e o cadastro usa: RG (rg, data_nascimento), comprovante de residência (endereco), certidão (estado_civil). Só o que estiver no documento; a confirmação mostra o antes e o depois de cada campo. Se algo estiver ilegível, pergunte em vez de inventar. ${CONFIRM_NOTE}`,
    kind: "write",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        cliente_id: { type: "string" },
        anexos: {
          type: "array",
          items: {
            type: "object",
            properties: { anexo_id: { type: "string" }, tipo: { type: "string", enum: [...DOC_KINDS] } },
            required: ["anexo_id", "tipo"],
          },
        },
        cnh: {
          type: "object",
          description: "Quando um anexo é a CNH: os dados dela, para atualizar o cadastro",
          properties: {
            numero: { type: "string", description: "Nº de registro da CNH" },
            emissao: { type: "string", description: "AAAA-MM-DD" },
            validade: { type: "string", description: "AAAA-MM-DD" },
          },
          required: ["numero", "emissao", "validade"],
        },
        dados: {
          type: "object",
          description: "O que os outros documentos trazem para o cadastro (só o que está impresso)",
          properties: {
            rg: { type: "string" },
            data_nascimento: { type: "string", description: "AAAA-MM-DD" },
            estado_civil: { type: "string", enum: [...MARITAL_STATUSES] },
            profissao: { type: "string" },
            endereco: {
              type: "object",
              properties: {
                logradouro: { type: "string" },
                numero: { type: "string" },
                bairro: { type: "string" },
                complemento: { type: "string" },
                cidade: { type: "string" },
                uf: { type: "string" },
                cep: { type: "string" },
              },
            },
          },
        },
      },
      required: ["cliente_id", "anexos"],
    },
    async prepare(input) {
      const data = parse(attachToCustomer, input);
      const customer = await prisma.customer.findUnique({
        where: { id: data.cliente_id },
        select: { id: true, name: true, driverLicenseValidUntil: true },
      });
      if (!customer) throw new ValidationError("Cliente não encontrado. Busque com buscar_clientes.");
      const files = await checkAttachments(data.anexos);
      if (data.cnh) cnhData(data.cnh); // invalid → the model hears it before proposing
      const before = customer.driverLicenseValidUntil?.toISOString().slice(0, 10);
      // Only what really changes; the whole record must still be valid.
      const record = await container.customers.getById(customer.id);
      const changes = documentChanges(data.dados).filter(
        (change) => !sameText(shownValue(record, change[0]), newValue(change)),
      );
      if (changes.length) {
        const check = createCustomerSchema.safeParse(mergedCustomer(record, changes));
        if (!check.success) throw new ValidationError(check.error.issues.map((i) => i.message).join("; "));
      }
      const updates = [data.cnh ? "a CNH" : null, changes.length ? "o cadastro" : null].filter(Boolean).join(" e ");
      return {
        summary: updates
          ? `Guardar ${files.length} documento(s) no cadastro de ${customer.name} e atualizar ${updates}`
          : `Guardar ${files.length} documento(s) no cadastro de ${customer.name}`,
        details: {
          Cliente: customer.name,
          Documentos: files.map((f) => `${DOC_KIND_LABEL[f.kind]} (${f.filename})`).join(", "),
          "CNH nova": data.cnh
            ? `nº ${data.cnh.numero} · emitida em ${day(data.cnh.emissao)} · válida até ${day(data.cnh.validade)}`
            : null,
          "CNH no cadastro hoje": data.cnh ? (before ? `válida até ${day(before)}` : "nenhuma") : null,
          ...Object.fromEntries(
            changes.map((change) => [change[1], `${shownValue(record, change[0])} → ${newValue(change)}`]),
          ),
        },
        payload: { customerId: customer.id, files, cnh: data.cnh ?? null, changes },
      };
    },
    async execute(payload) {
      const { customerId, files, cnh, changes = [] } = payload as {
        customerId: string;
        files: { id: string; kind: string }[];
        cnh?: z.infer<typeof cnhInput> | null;
        changes?: FieldChange[];
      };
      if (cnh) await container.customers.updateCnh(customerId, cnhData(cnh));
      let asaasWarning: string | null = null;
      if (changes.length) {
        // Re-read: someone may have edited the record since the proposal.
        const record = await container.customers.getById(customerId);
        await container.customers.update(customerId, mergedCustomer(record, changes));
        // Like the form: the Asaas record follows (best-effort).
        try {
          await container.billing.pushCustomerToAsaas(customerId);
        } catch (error) {
          asaasWarning = error instanceof Error ? error.message : "Falha ao sincronizar com o Asaas";
        }
      }
      const filed = await fileUnderCustomer(customerId, files);
      return {
        documentos_guardados: filed,
        cnh_atualizada: Boolean(cnh),
        campos_atualizados: changes.map((change) => change[1]),
        ...(asaasWarning ? { aviso_asaas: `Cadastro salvo, mas o Asaas não atualizou: ${asaasWarning}` } : {}),
        link: gestao(`clientes/${customerId}`),
      };
    },
  },
  {
    name: "ajustar_contatos_de_emergencia",
    title: "Contatos de emergência do cliente",
    description: `Acrescenta, corrige ou remove contatos de emergência de um cliente (a lista do cadastro, até ${MAX_EMERGENCY_CONTACTS}): nome, vínculo (mãe, cônjuge, amigo…), telefone e e-mail. O e-mail de cada contato recebe cópia das cobranças no Asaas e eles aparecem como signatários possíveis. adicionar = contatos novos no fim da lista; corrigir = {posicao (1 = o primeiro da lista em ver_cliente), e só os campos que mudam}; remover = posições. Ache o cliente com buscar_clientes e veja a lista atual em ver_cliente. Não invente telefone nem e-mail: o que não foi dito fica vazio. ${CONFIRM_NOTE}`,
    kind: "write",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        cliente_id: { type: "string" },
        adicionar: {
          type: "array",
          items: {
            type: "object",
            properties: {
              nome: { type: "string" },
              vinculo: { type: "string" },
              telefone: { type: "string" },
              email: { type: "string" },
            },
          },
        },
        corrigir: {
          type: "array",
          items: {
            type: "object",
            properties: {
              posicao: { type: "integer" },
              nome: { type: "string" },
              vinculo: { type: "string" },
              telefone: { type: "string" },
              email: { type: "string" },
            },
            required: ["posicao"],
          },
        },
        remover: { type: "array", items: { type: "integer" }, description: "Posições (1 = o primeiro)" },
      },
      required: ["cliente_id"],
    },
    async prepare(input) {
      const data = parse(emergencyContactsInput, input);
      const record = await container.customers.getById(data.cliente_id).catch(() => null);
      if (!record) throw new ValidationError("Cliente não encontrado. Busque com buscar_clientes.");
      const before = record.emergencyContacts;
      const next = applyContactChanges(before, data);
      const check = createCustomerSchema.safeParse({
        ...mergedCustomer(record, []),
        emergencyContacts: next.map(contactInput),
      });
      if (!check.success) throw new ValidationError(check.error.issues.map((i) => i.message).join("; "));
      return {
        summary: `Contatos de emergência de ${record.name}: ${before.length} → ${check.data.emergencyContacts.length}`,
        details: {
          Cliente: record.name,
          Antes: before.length ? before.map(contactLine).join(" | ") : "nenhum",
          Depois: check.data.emergencyContacts.length
            ? check.data.emergencyContacts.map(contactLine).join(" | ")
            : "nenhum",
        },
        payload: { customerId: record.id, contacts: check.data.emergencyContacts },
      };
    },
    async execute(payload) {
      const { customerId, contacts } = payload as { customerId: string; contacts: EmergencyContact[] };
      // Re-read: só a lista muda; o resto do cadastro é o de agora.
      const record = await container.customers.getById(customerId);
      await container.customers.update(customerId, {
        ...mergedCustomer(record, []),
        emergencyContacts: contacts.map(contactInput),
      });
      let asaasWarning: string | null = null;
      try {
        // Os e-mails dos contatos recebem cópia das cobranças no Asaas.
        await container.billing.pushCustomerToAsaas(customerId);
      } catch (error) {
        asaasWarning = error instanceof Error ? error.message : "Falha ao sincronizar com o Asaas";
      }
      return {
        contatos: contacts.length,
        ...(asaasWarning ? { aviso_asaas: `Cadastro salvo, mas o Asaas não atualizou: ${asaasWarning}` } : {}),
        link: gestao(`clientes/${customerId}`),
      };
    },
  },
  {
    name: "criar_locacao_rascunho",
    title: "Criar locação (rascunho)",
    description: `Cria uma locação em RASCUNHO para um cliente: veículo (id ou placa), início, valor e periodicidade (${RATE_PERIODS.join(", ")}), e opcionalmente fim, forma de pagamento (${PAYMENT_METHODS.join(", ")}), dia da cobrança (0=domingo … 6=sábado), caução (tipo ${CAUTION_TYPES.join("/")}, total, valor da parcela, dia) e observações. Pós-pago/pré-pago vai em vencimento. No mensal, o DIA do vencimento (ex.: todo dia 05) não é campo da locação: ele é a data da 1ª cobrança, escolhida ao habilitar a cobrança automática — diga isso à pessoa. Rascunho não cobra nada e não tira o veículo da frota: a equipe ativa depois. Em seguida, o contrato: abrir_rascunho_contrato. Valores vêm do que a pessoa disse ou da ficha — nunca invente; consulte listar_planos se ela citar um plano. ${CONFIRM_NOTE}`,
    kind: "write",
    channels: ["chat", "mcp"],
    inputSchema: {
      type: "object",
      properties: {
        cliente_id: { type: "string" },
        veiculo: { type: "string", description: "Id ou placa" },
        inicio: { type: "string", description: "AAAA-MM-DD" },
        fim: { type: "string", description: "AAAA-MM-DD (opcional)" },
        valor: { type: "number", description: "Valor do aluguel por período, em reais" },
        periodicidade: { type: "string", enum: [...RATE_PERIODS] },
        forma_pagamento: { type: "string", enum: [...PAYMENT_METHODS] },
        dia_cobranca: { type: "integer", description: "Semanal: dia da semana do vencimento (0=domingo … 6=sábado)" },
        vencimento: {
          type: "string",
          enum: ["fim_do_ciclo", "inicio_do_ciclo"],
          description: "fim_do_ciclo = pós-pago (padrão); inicio_do_ciclo = pré-pago",
        },
        caucao: {
          type: "object",
          properties: {
            tipo: { type: "string", enum: [...CAUTION_TYPES] },
            total: { type: "number" },
            valor_parcela: { type: "number" },
            dia: { type: "integer", description: "0=domingo … 6=sábado" },
          },
          required: ["tipo"],
        },
        observacoes: { type: "string" },
        origens: ORIGINS_SCHEMA("veiculo, inicio, fim, valor, periodicidade, forma_pagamento, dia_cobranca, vencimento, caucao, observacoes"),
      },
      required: ["cliente_id", "veiculo", "inicio", "valor", "periodicidade"],
    },
    async prepare(input) {
      const data = parse(newRental, input);
      const customer = await prisma.customer.findUnique({ where: { id: data.cliente_id }, select: { id: true, name: true } });
      if (!customer) throw new ValidationError("Cliente não encontrado. Busque com buscar_clientes ou cadastre antes.");
      const plate = data.veiculo.toUpperCase().replace(/[^A-Z0-9]/g, "");
      const vehicle = await prisma.vehicle.findFirst({
        where: { OR: [{ id: data.veiculo }, { plate }] },
        include: VEHICLE_INCLUDE,
      });
      if (!vehicle) throw new ValidationError("Veículo não encontrado. Busque com buscar_veiculos.");
      const rental = createRentalSchema.safeParse({
        customerId: customer.id,
        vehicleId: vehicle.id,
        startDate: data.inicio,
        endDate: data.fim,
        rate: data.valor,
        ratePeriod: data.periodicidade,
        paymentMethod: data.forma_pagamento,
        paymentWeekday: data.dia_cobranca,
        rentBillingTiming: data.vencimento ? TIMINGS[data.vencimento] : undefined,
        cautionType: data.caucao?.tipo,
        cautionTotal: data.caucao?.total,
        cautionInstallmentValue: data.caucao?.valor_parcela,
        cautionWeekday: data.caucao?.dia,
        notes: data.observacoes,
        status: "DRAFT",
        source: "SYSTEM",
      });
      if (!rental.success) throw new ValidationError(rental.error.issues.map((i) => i.message).join("; "));
      const caution = data.caucao
        ? [
            CAUTION_LABEL[data.caucao.tipo],
            data.caucao.total != null ? `total ${brl(data.caucao.total)}` : null,
            data.caucao.valor_parcela != null ? `parcela ${brl(data.caucao.valor_parcela)}` : null,
            data.caucao.dia != null ? `às ${WEEKDAYS[data.caucao.dia]}s` : null,
          ]
            .filter(Boolean)
            .join(", ")
        : null;
      return {
        summary: `Criar a locação (rascunho) de ${customer.name} com ${vehicleLabel(vehicle)}, ${brl(data.valor)} ${RATE_PERIOD_LABEL[data.periodicidade]}`,
        details: {
          Cliente: customer.name,
          Veículo: vehicleLabel(vehicle),
          "Situação do veículo": vehicle.status === "AVAILABLE" ? "Disponível" : `Atenção: ${vehicle.status}`,
          Início: day(data.inicio),
          Fim: data.fim ? day(data.fim) : null,
          Aluguel: `${brl(data.valor)} ${RATE_PERIOD_LABEL[data.periodicidade]}`,
          "Forma de pagamento": data.forma_pagamento ?? null,
          "Dia da cobrança": data.dia_cobranca != null ? WEEKDAYS[data.dia_cobranca] : null,
          Vencimento: data.vencimento === "inicio_do_ciclo" ? "Início do ciclo (pré-pago)" : "Fim do ciclo (pós-pago)",
          Caução: caution,
          Observações: data.observacoes ?? null,
        },
        payload: rental.data,
        form: {
          kind: "rental",
          values: {
            customerId: customer.id,
            customerLabel: customer.name,
            vehicleId: vehicle.id,
            vehicleLabel: vehicleLabel(vehicle),
            startDate: data.inicio,
            endDate: data.fim ?? null,
            rate: data.valor,
            ratePeriod: data.periodicidade,
            paymentMethod: data.forma_pagamento ?? null,
            paymentWeekday: data.dia_cobranca ?? null,
            rentBillingTiming: data.vencimento ? TIMINGS[data.vencimento] : null,
            cautionType: data.caucao?.tipo ?? null,
            cautionTotal: data.caucao?.total ?? null,
            cautionInstallmentValue: data.caucao?.valor_parcela ?? null,
            cautionWeekday: data.caucao?.dia ?? null,
            notes: data.observacoes ?? null,
          },
          origins: mapOrigins(data.origens, RENTAL_FIELD),
        },
      };
    },
    async execute(payload) {
      const data = payload as z.infer<typeof createRentalSchema>;
      const rental = await container.rentals.create({
        ...data,
        startDate: new Date(data.startDate),
        endDate: data.endDate ? new Date(data.endDate) : null,
      });
      return {
        locacao_id: rental.id,
        codigo: rental.code,
        situacao: "Rascunho",
        link: gestao(`locacoes/${rental.id}`),
        proximo_passo:
          "O contrato: abrir_rascunho_contrato com esta locação (exige CNH válida no cadastro). Gerar o PDF e mandar para assinatura a pessoa faz no sistema.",
      };
    },
    // Saved through the rental form: nothing left but to say what was created.
    async fulfill(_payload, rentalId) {
      const rental = await prisma.rental.findUnique({ where: { id: rentalId }, select: { id: true, code: true } });
      if (!rental) throw new ValidationError("Locação não encontrada.");
      return {
        locacao_id: rental.id,
        codigo: rental.code,
        proximo_passo: "O contrato: abrir_rascunho_contrato com esta locação.",
      };
    },
  },
];
