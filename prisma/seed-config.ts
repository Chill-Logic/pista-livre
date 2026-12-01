import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { slugify } from "../src/core/shared/slug";
import { env } from "../src/infra/config/env";
import { fieldCipher } from "../src/infra/crypto/field-cipher";

/**
 * Reference/config seed — **idempotent** (upserts), sem dados de demo (admin,
 * marcas/modelos, veículos de exemplo). Seguro para rodar em produção; roda no
 * boot do container prod (`db:seed:config`). O seed de dev (`seed.ts`) chama
 * isto e adiciona os dados de demo por cima.
 */

export const vehicleTypes = [
  { id: 1, name: "Carro" },
  { id: 2, name: "Moto" },
  { id: 3, name: "Van" },
];

export const categories = [
  { id: 1, typeId: 1, name: "Hatch" },
  { id: 2, typeId: 1, name: "Sedan" },
  { id: 3, typeId: 1, name: "SUV" },
  { id: 4, typeId: 1, name: "Picape" },
  { id: 5, typeId: 2, name: "Street" },
  { id: 6, typeId: 2, name: "Scooter" },
  { id: 7, typeId: 2, name: "Trail" },
  { id: 8, typeId: 2, name: "Naked" },
  { id: 9, typeId: 2, name: "Custom" },
  { id: 10, typeId: 3, name: "Passageiro / Minivan" },
  { id: 11, typeId: 3, name: "Furgão / Carga" },
  { id: 12, typeId: 3, name: "Executiva" },
];

export interface ConfigSeedResult {
  typeIdBySeedId: Map<number, string>;
  categoryIdBySeedId: Map<number, string>;
}

export async function seedConfig(
  prisma: PrismaClient,
): Promise<ConfigSeedResult> {
  // The operating company (single tenant today). Idempotent by slug; seeded in
  // prod so the CNPJ/company data exists without a manual step. Values mirror the
  // legacy hardcode in src/infra/config/company.ts (used by contracts for now).
  const companySlug = "pista-livre";
  const company = await prisma.company.upsert({
    where: { slug: companySlug },
    update: {},
    create: {
      slug: companySlug,
      document: "66792258000186", // normalizado (sem máscara); alfanumérico-ready
      legalName: "PISTA LIVRE LOCACOES LTDA",
      tradeName: "Pista Livre",
      representative: "Leonardo da Silva Neves",
      addressLine: "Rua Projetada, 177 - 0103 - BLOCO 02 - FONSECA",
      city: "Niterói",
      state: "RJ",
      zip: "24.130-773",
    },
  });
  console.log("Config: company (pista-livre)");

  // Bootstrap das integrações a partir do env (uma vez) — leva as chaves do env
  // pro DB (cifradas) sem re-digitar. Só cria se ainda não existe E se a chave
  // principal do provider está no env. Depois disso, o DB é a fonte.
  async function bootstrapIntegration(
    provider: string,
    hasKey: boolean,
    cfg: Record<string, string>,
  ): Promise<void> {
    if (!hasKey) return;
    const existing = await prisma.integration.findUnique({
      where: { companyId_provider: { companyId: company.id, provider } },
    });
    if (existing) return;
    await prisma.integration.create({
      data: {
        companyId: company.id,
        provider,
        config: fieldCipher.encrypt(JSON.stringify(cfg)),
        active: true,
      },
    });
    console.log(`Config: bootstrapped ${provider} integration from env`);
  }
  await bootstrapIntegration("asaas", !!env.ASAAS_API_KEY, {
    apiUrl: env.ASAAS_API_URL,
    apiKey: env.ASAAS_API_KEY,
    webhookToken: env.ASAAS_WEBHOOK_TOKEN,
  });
  await bootstrapIntegration("clicksign", !!env.CLICKSIGN_API_TOKEN, {
    apiUrl: env.CLICKSIGN_API_URL,
    apiToken: env.CLICKSIGN_API_TOKEN,
    webhookSecret: env.CLICKSIGN_WEBHOOK_SECRET,
  });

  // Multi-tenant Fatia 3: aponta as linhas existentes das tabelas de escopo de
  // empresa para a empresa única. Idempotente (só onde companyId ainda é NULL).
  const COMPANY_SCOPED_TABLES = [
    "users",
    "customers",
    "vehicles",
    "rentals",
    "contracts",
    "contract_templates",
    "payments",
    "debts",
    "customer_debts",
    "reimbursement_requests",
    "documents",
    "inspections",
    "maintenances",
    "maintenance_requests",
    "suppliers",
    "inspection_requirements",
    "inspection_policy",
    "plans",
    "questionnaire_sessions",
    "statement_notes",
    "statement_exports",
    "partners",
    "partner_contracts",
    "payment_cards",
    "notes",
  ];
  let scoped = 0;
  for (const table of COMPANY_SCOPED_TABLES) {
    scoped += await prisma.$executeRawUnsafe(
      `UPDATE "${table}" SET "companyId" = $1 WHERE "companyId" IS NULL`,
      company.id,
    );
  }
  if (scoped > 0) console.log(`Config: backfilled companyId em ${scoped} linhas`);

  const typeIdBySeedId = new Map<number, string>();
  for (const t of vehicleTypes) {
    const slug = slugify(t.name);
    const row = await prisma.vehicleType.upsert({
      where: { slug },
      update: { name: t.name },
      create: { name: t.name, slug },
    });
    typeIdBySeedId.set(t.id, row.id);
  }
  console.log(`Config: ${vehicleTypes.length} vehicle types`);

  // Categories are edited in Frota › Categorias: the defaults go in only for a
  // type that has none yet (a fresh install), never over what was renamed or
  // deleted there — this seed runs on every deploy.
  const categoryIdBySeedId = new Map<number, string>();
  const typesWithCategories = new Set(
    (await prisma.category.findMany({ select: { vehicleTypeId: true }, distinct: ["vehicleTypeId"] })).map(
      (row) => row.vehicleTypeId,
    ),
  );
  let createdCategories = 0;
  for (const c of categories) {
    const slug = slugify(c.name);
    const vehicleTypeId = typeIdBySeedId.get(c.typeId)!;
    const row = typesWithCategories.has(vehicleTypeId)
      ? await prisma.category.findUnique({ where: { vehicleTypeId_slug: { vehicleTypeId, slug } } })
      : await prisma.category.create({ data: { name: c.name, slug, vehicleTypeId } });
    if (!typesWithCategories.has(vehicleTypeId)) createdCategories++;
    if (row) categoryIdBySeedId.set(c.id, row.id);
  }
  console.log(`Config: ${createdCategories} default categories created`);

  // Document categories, per owner type.
  const docCategoriesByOwner = {
    VEHICLE: ["Foto", "Nota Fiscal", "CRLV", "IPVA", "Seguro", "Vistoria", "Outro"],
    CUSTOMER: ["RG", "CNH", "CPF", "Comprovante de Residência", "Selfie", "Outro"],
    RENTAL: [
      "Contrato",
      "Contrato assinado",
      // O contrato de locação em si (o gerado pelo sistema): ao assinar, o
      // webhook troca para o "Assinado" sozinho. "Contrato" fica para os outros.
      "Contrato de Locação",
      "Contrato de Locação Assinado",
      "Nota Fiscal",
      "Reembolso",
      "Comprovante de pagamento",
      "Vistoria",
      "Outro",
    ],
    MAINTENANCE: [
      "Recibo",
      "Nota Fiscal",
      "Comprovante de transferência",
      "Orçamento",
      "Painel/Hodômetro",
      "Foto",
      "Outro",
    ],
    SUPPLIER: ["Contrato", "Nota Fiscal", "Comprovante", "Outro"],
    COMPANY: [
      "Contrato Social",
      "Cartão CNPJ",
      "Inscrição Estadual",
      "Alvará",
      "Certidão",
      "Procuração",
      "Outro",
    ],
    LEAD: ["Proposta", "Outro"],
    LEAD_ACTIVITY: ["Anexo"],
    // Proposta avulsa (sem lead): o PDF pertence à própria proposta.
    PROPOSAL: ["Proposta"],
    // Comprovante que o cliente anexa ao PEDIDO de reembolso (opcional).
    // A equipe também anexa (o recibo que o cliente mandou por WhatsApp).
    REIMBURSEMENT: ["Recibo", "Nota Fiscal", "Comprovante", "Orçamento", "Painel/Hodômetro", "Foto", "Outro"],
    // Pedido de manutenção: a foto do painel (obrigatória) e fotos do problema.
    MAINTENANCE_REQUEST: ["Painel/Hodômetro", "Foto", "Orçamento", "Outro"],
    // O que prova um pagamento — sobretudo o que entra FORA do Asaas (pix
    // direto), onde não há fatura do gateway para servir de prova.
    PAYMENT: ["Comprovante", "Recibo", "Nota Fiscal", "Outro"],
    // O que formaliza o empréstimo que a empresa TOMOU (e prova a entrada).
    DEBT: ["Comprovante", "Contrato", "Nota promissória", "Outro"],
    // O que prova que devolvemos o dinheiro ao credor (débitos da empresa).
    DEBT_PAYMENT: ["Comprovante", "Recibo", "Nota Fiscal", "Outro"],
    // O que formaliza o débito do CLIENTE com a gente (termo de acordo, B.O.).
    CUSTOMER_DEBT: ["Termo de acordo", "Orçamento", "Boletim de ocorrência", "Outro"],
    // O que prova uma despesa da operação (conta do mês ou avulsa).
    EXPENSE: ["Comprovante", "Boleto", "Nota Fiscal", "Recibo", "Outro"],
    // Papéis de quem trabalha na empresa.
    USER: ["Documento de identidade", "Comprovante de residência", "Contrato de trabalho", "Outro"],
    // Papéis do parceiro (pessoa ou empresa).
    PARTNER: [
      "Documento de identidade",
      "Comprovante de residência",
      "Contrato social",
      "Cartão CNPJ",
      "Outro",
    ],
  } as const;
  type OwnerType = keyof typeof docCategoriesByOwner;
  let categoryCount = 0;
  for (const [ownerType, names] of Object.entries(docCategoriesByOwner)) {
    for (const name of names) {
      const slug = slugify(name);
      await prisma.documentCategory.upsert({
        where: { ownerType_slug: { ownerType: ownerType as OwnerType, slug } },
        update: { name },
        create: { ownerType: ownerType as OwnerType, name, slug },
      });
      categoryCount++;
    }
  }
  console.log(`Config: ${categoryCount} document categories`);

  // Base contract template, from docs/contracts/*.html.
  const contractsDir = join(process.cwd(), "docs", "contracts");
  const bodyHtml = readFileSync(
    join(contractsDir, "locacao-veiculo.base.html"),
    "utf8",
  )
    .replace(/^<!--[\s\S]*?-->\s*/, "")
    .trim();
  const variantsRaw = readFileSync(
    join(contractsDir, "caucao.variantes.html"),
    "utf8",
  );
  const variantClause = (slug: string): string =>
    variantsRaw
      .match(
        new RegExp(`<template data-variant="${slug}"[^>]*>([\\s\\S]*?)</template>`),
      )?.[1]
      .trim() ?? "";
  const caucaoClauses = {
    FIXED: variantClause("caucao-fixo"),
    WEEKLY: variantClause("caucao-parcelado-semanal"),
    INSTALLMENTS: variantClause("caucao-parcelado-n"),
  };
  const templateName = "Locação de veículo (padrão)";
  await prisma.contractTemplate.upsert({
    where: { slug: slugify(templateName) },
    update: { name: templateName, bodyHtml, caucaoClauses },
    create: {
      name: templateName,
      slug: slugify(templateName),
      bodyHtml,
      caucaoClauses,
      version: 1,
      active: true,
    },
  });
  console.log("Config: base contract template");

  // Base proposal template ("Proposta de locação" / minuta) — versão enxuta,
  // com cláusulas OPCIONAIS (viram checkbox na emissão).
  const proposalBody = [
    "<h1>Proposta de locação</h1>",
    "<p>{{lead.name}}, muito obrigado pelo preenchimento! Temos disponível uma <strong>{{vehicle.brandModel}} {{vehicle.year}}</strong>{{#if vehicle.color}}, cor {{vehicle.color}}{{/if}} — é do seu interesse?</p>",
    "<p>Segue um resumo da proposta. É um documento de apresentação; os termos completos ficam no contrato de locação.</p>",
    "<h2>Condições</h2>",
    "<ul>",
    "{{#if proposal.cautionTotal}}<li>Caução de <strong>{{proposal.cautionTotal}}</strong> para retirar o veículo.</li>{{/if}}",
    "<li>Aluguel {{proposal.ratePeriod}} de <strong>{{proposal.rate}}</strong>.</li>",
    "{{#if proposal.startDate}}<li>Início previsto: {{proposal.startDate}}.</li>{{/if}}",
    "</ul>",
    "{{#if proposal.notes}}<p>{{proposal.notes}}</p>{{/if}}",
    "{{{clauses}}}",
    "<p style=\"margin-top:2rem\">{{company.legalName}} — {{proposal.place}}.</p>",
  ].join("\n");
  const proposalClauses = [
    {
      key: "pagamento",
      label: "Forma de pagamento (pós-pago)",
      html: "<p>O aluguel é <strong>pós-pago</strong> — você usa e depois paga, cobrado por PIX ou boleto com vencimento combinado.</p>",
    },
    {
      key: "manutencao",
      label: "Manutenção (por nossa conta via reembolso)",
      html: "<p><strong>Manutenção por nossa conta:</strong> você realiza o serviço, registra no sistema com o comprovante e solicita o reembolso.</p>",
    },
    {
      key: "vistoria",
      label: "Vistoria periódica",
      html: "<p>Vistoria obrigatória pelo sistema a cada <strong>15 dias ou 1.000 km</strong> rodados (o que ocorrer primeiro).</p>",
    },
    {
      key: "seguro",
      label: "Seguro + rastreador",
      html: "<p>Veículo com <strong>seguro + rastreador</strong> inclusos.</p>",
    },
    {
      key: "franquia",
      label: "Franquia (por conta do locatário)",
      html: "<p>Em caso de sinistro, o <strong>locatário é responsável pela franquia</strong> do seguro, conforme as condições da apólice.</p>",
    },
    {
      key: "devolucao",
      label: "Devolução e vistoria de entrega",
      html: "<p>A devolução segue as condições do contrato, com vistoria de entrega para conferência do estado e da quilometragem.</p>",
    },
    {
      key: "documentacao",
      label: "Documentação necessária",
      html: "<p>Para efetivar: CNH válida, comprovante de residência e os demais documentos solicitados pela equipe.</p>",
    },
  ];
  const proposalName = "Proposta de locação (padrão)";
  await prisma.proposalTemplate.upsert({
    where: { slug: slugify(proposalName) },
    update: { name: proposalName, bodyHtml: proposalBody, clauses: proposalClauses },
    create: {
      name: proposalName,
      slug: slugify(proposalName),
      bodyHtml: proposalBody,
      clauses: proposalClauses,
      version: 1,
      active: true,
    },
  });
  console.log("Config: base proposal template");

  // Inspection requirements per vehicle type (photo slots; km is built-in).
  const inspectionPhotosBySeedId: Record<number, string[]> = {
    1: ["Frente", "Traseira", "Lateral direita", "Lateral esquerda", "Painel / hodômetro", "Interior"],
    2: ["Frente", "Traseira", "Lateral direita", "Lateral esquerda", "Painel / hodômetro"],
    3: ["Frente", "Traseira", "Lateral direita", "Lateral esquerda", "Painel / hodômetro", "Interior"],
  };
  let reqCount = 0;
  for (const [seedId, labels] of Object.entries(inspectionPhotosBySeedId)) {
    const vehicleTypeId = typeIdBySeedId.get(Number(seedId));
    if (!vehicleTypeId) continue;
    for (let i = 0; i < labels.length; i++) {
      const label = labels[i];
      await prisma.inspectionRequirement.upsert({
        where: { vehicleTypeId_key: { vehicleTypeId, key: slugify(label) } },
        update: { label, kind: "PHOTO", position: i },
        create: {
          vehicleTypeId,
          kind: "PHOTO",
          key: slugify(label),
          label,
          required: true,
          position: i,
        },
      });
      reqCount++;
    }
  }
  console.log(`Config: ${reqCount} inspection requirements`);

  // Planos comerciais — só na PRIMEIRA vez (se a locadora já cadastrou/apagou
  // os seus, não recriamos: preço é decisão do dono, não config do sistema).
  if ((await prisma.plan.count()) === 0) {
    const included = [
      "Documentação anual do veículo regularizada",
      "Revisões e trocas de óleo inclusas",
      "Manutenções necessárias durante o contrato",
    ];
    await prisma.plan.createMany({
      data: [
        {
          companyId: company.id,
          name: "Plano flexível",
          slug: "plano-flexivel",
          description:
            "Sem fidelidade — encerra quando quiser. Locação inicial de 30 dias, renovável.",
          rate: 460,
          ratePeriod: "WEEKLY",
          durationMonths: 1,
          renewable: true,
          noFidelity: true,
          ownershipAtEnd: false,
          highlights: included,
          sortOrder: 1,
        },
        {
          companyId: company.id,
          name: "Plano 12 meses",
          slug: "plano-12-meses",
          description: "Mensalidade menor com contrato de 12 meses.",
          rate: 1800,
          ratePeriod: "MONTHLY",
          durationMonths: 12,
          ownershipAtEnd: false,
          highlights: included,
          sortOrder: 2,
        },
        {
          companyId: company.id,
          name: "Plano com opção de aquisição",
          slug: "plano-com-opcao-de-aquisicao",
          description:
            "28 meses — ao cumprir o contrato, o veículo passa a ser seu.",
          rate: 1600,
          ratePeriod: "MONTHLY",
          durationMonths: 28,
          ownershipAtEnd: true,
          highlights: included,
          sortOrder: 3,
        },
      ],
    });
    console.log("Config: 3 planos comerciais base");
  }

  const existingPolicy = await prisma.inspectionPolicy.findFirst();
  if (!existingPolicy) {
    await prisma.inspectionPolicy.create({ data: {} });
    console.log("Config: default inspection policy");
  }

  return { typeIdBySeedId, categoryIdBySeedId };
}

// Standalone runner (prod: `npm run db:seed:config`).
async function main() {
  const prisma = new PrismaClient();
  try {
    await seedConfig(prisma);
    console.log("Config seed done.");
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
