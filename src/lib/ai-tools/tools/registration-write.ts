import { z } from "zod";
import { createCustomerSchema, updateCnhSchema } from "@/core/customers/customer.dto";
import { MARITAL_STATUSES } from "@/core/customers/customer.entity";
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
});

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
    description: `Guarda arquivos enviados no chat (anexo_id + tipo) no cadastro de um cliente que já existe ("essa é a CNH do Fulano": busque o cliente com buscar_clientes). Se um anexo for a CNH, leia e passe também \`cnh\` (número de registro, emissão e validade, exatamente como impressos): o cadastro do cliente passa a ter essa CNH, que libera o contrato. Se algo estiver ilegível, pergunte em vez de inventar. ${CONFIRM_NOTE}`,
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
      return {
        summary: data.cnh
          ? `Guardar ${files.length} documento(s) no cadastro de ${customer.name} e atualizar a CNH (validade ${day(data.cnh.validade)})`
          : `Guardar ${files.length} documento(s) no cadastro de ${customer.name}`,
        details: {
          Cliente: customer.name,
          Documentos: files.map((f) => `${DOC_KIND_LABEL[f.kind]} (${f.filename})`).join(", "),
          "CNH nova": data.cnh
            ? `nº ${data.cnh.numero} · emitida em ${day(data.cnh.emissao)} · válida até ${day(data.cnh.validade)}`
            : null,
          "CNH no cadastro hoje": data.cnh ? (before ? `válida até ${day(before)}` : "nenhuma") : null,
        },
        payload: { customerId: customer.id, files, cnh: data.cnh ?? null },
      };
    },
    async execute(payload) {
      const { customerId, files, cnh } = payload as {
        customerId: string;
        files: { id: string; kind: string }[];
        cnh?: z.infer<typeof cnhInput> | null;
      };
      if (cnh) await container.customers.updateCnh(customerId, cnhData(cnh));
      const filed = await fileUnderCustomer(customerId, files);
      return { documentos_guardados: filed, cnh_atualizada: Boolean(cnh), link: gestao(`clientes/${customerId}`) };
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
