import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { slugify } from "../src/core/shared/slug";

const prisma = new PrismaClient();

// Catalogue provided by the product. Slugs are generated from names, never
// stored here — see slugify().
const vehicleTypes = [
  { id: 1, name: "Carro" },
  { id: 2, name: "Moto" },
  { id: 3, name: "Van" },
];

const categories = [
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

const vehicles = [
  { id: 1, categoryId: 1, type: "carro", brand: "Volkswagen", model: "Polo TSI", year: 2024 },
  { id: 2, categoryId: 2, type: "carro", brand: "Toyota", model: "Corolla Altis", year: 2023 },
  { id: 3, categoryId: 3, type: "carro", brand: "Jeep", model: "Compass Longitude", year: 2024 },
  { id: 4, categoryId: 4, type: "carro", brand: "Fiat", model: "Toro Volcano", year: 2023 },
  { id: 5, categoryId: 5, type: "moto", brand: "Honda", model: "CG 160 Titan", year: 2024 },
  { id: 6, categoryId: 6, type: "moto", brand: "Yamaha", model: "NMAX 160 Connected", year: 2023 },
  { id: 7, categoryId: 7, type: "moto", brand: "Honda", model: "NXR 160 Bros", year: 2024 },
  { id: 8, categoryId: 8, type: "moto", brand: "Yamaha", model: "MT-07", year: 2023 },
  { id: 9, categoryId: 9, type: "moto", brand: "Royal Enfield", model: "Meteor 350", year: 2024 },
  { id: 10, categoryId: 10, type: "van", brand: "Renault", model: "Master Minibus", year: 2023 },
  { id: 11, categoryId: 11, type: "van", brand: "Fiat", model: "Ducato Maxi Cargo", year: 2024 },
  { id: 12, categoryId: 12, type: "van", brand: "Mercedes-Benz", model: "Sprinter 417 Executiva", year: 2024 },
];

// Deterministic, unique identifiers derived from the seed id.
const dailyRateByType: Record<string, number> = { carro: 180, moto: 90, van: 300 };
const plateFor = (i: number) => `PLA${String(1000 + i)}`;
const chassisFor = (i: number) => `9BWZZZ000${String(i).padStart(8, "0")}`;
const renavamFor = (i: number) => String(10000000000 + i);

async function main() {
  const passwordHash = await bcrypt.hash("admin123", 10);
  const admin = await prisma.user.upsert({
    where: { email: "admin@pistalivre.dev" },
    update: { passwordHash, role: "ADMIN" },
    create: {
      name: "Admin",
      email: "admin@pistalivre.dev",
      passwordHash,
      role: "ADMIN",
    },
  });
  console.log(`Seeded admin user: ${admin.email} (password: admin123)`);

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
  console.log(`Seeded ${vehicleTypes.length} vehicle types`);

  const categoryIdBySeedId = new Map<number, string>();
  for (const c of categories) {
    const slug = slugify(c.name);
    const vehicleTypeId = typeIdBySeedId.get(c.typeId)!;
    const row = await prisma.category.upsert({
      where: { vehicleTypeId_slug: { vehicleTypeId, slug } },
      update: { name: c.name },
      create: { name: c.name, slug, vehicleTypeId },
    });
    categoryIdBySeedId.set(c.id, row.id);
  }
  console.log(`Seeded ${categories.length} categories`);

  // Brands and models are created on demand from the vehicles (find-or-create).
  const brandIdBySlug = new Map<string, string>();
  const modelIdByKey = new Map<string, string>();

  async function ensureBrand(name: string): Promise<string> {
    const slug = slugify(name);
    if (!brandIdBySlug.has(slug)) {
      const row = await prisma.brand.upsert({
        where: { slug },
        update: {},
        create: { name, slug },
      });
      brandIdBySlug.set(slug, row.id);
    }
    return brandIdBySlug.get(slug)!;
  }

  async function ensureModel(brandId: string, name: string): Promise<string> {
    const slug = slugify(name);
    const key = `${brandId}:${slug}`;
    if (!modelIdByKey.has(key)) {
      const row = await prisma.model.upsert({
        where: { brandId_slug: { brandId, slug } },
        update: {},
        create: { name, slug, brandId },
      });
      modelIdByKey.set(key, row.id);
    }
    return modelIdByKey.get(key)!;
  }

  for (const v of vehicles) {
    const plate = plateFor(v.id);
    const brandId = await ensureBrand(v.brand);
    const modelId = await ensureModel(brandId, v.model);
    await prisma.vehicle.upsert({
      where: { plate },
      update: {},
      create: {
        plate,
        categoryId: categoryIdBySeedId.get(v.categoryId)!,
        modelId,
        year: v.year,
        chassis: chassisFor(v.id),
        renavam: renavamFor(v.id),
        rate: dailyRateByType[v.type] ?? 150,
        ratePeriod: "DAILY",
        mileage: v.id * 1500,
      },
    });
  }
  console.log(
    `Seeded ${brandIdBySlug.size} brands, ${modelIdByKey.size} models, ${vehicles.length} vehicles`,
  );

  // Document categories, scoped per owner type.
  const docCategoriesByOwner = {
    VEHICLE: ["Foto", "Nota Fiscal", "CRLV", "IPVA", "Seguro", "Vistoria", "Outro"],
    CUSTOMER: [
      "RG",
      "CNH",
      "CPF",
      "Comprovante de Residência",
      "Selfie",
      "Outro",
    ],
    RENTAL: [
      "Contrato",
      "Contrato assinado",
      "Nota Fiscal",
      "Reembolso",
      "Comprovante de pagamento",
      "Vistoria",
      "Outro",
    ],
  } as const;

  type OwnerType = keyof typeof docCategoriesByOwner;
  let categoryCount = 0;
  for (const [ownerType, names] of Object.entries(docCategoriesByOwner)) {
    for (const name of names) {
      const slug = slugify(name);
      await prisma.documentCategory.upsert({
        where: {
          ownerType_slug: { ownerType: ownerType as OwnerType, slug },
        },
        update: { name },
        create: { ownerType: ownerType as OwnerType, name, slug },
      });
      categoryCount++;
    }
  }
  console.log(`Seeded ${categoryCount} document categories`);

  // Base contract template, from docs/contracts/*.html.
  const contractsDir = join(process.cwd(), "docs", "contracts");
  const baseRaw = readFileSync(
    join(contractsDir, "locacao-veiculo.base.html"),
    "utf8",
  );
  const bodyHtml = baseRaw.replace(/^<!--[\s\S]*?-->\s*/, "").trim();
  const variantsRaw = readFileSync(
    join(contractsDir, "caucao.variantes.html"),
    "utf8",
  );
  const variantClause = (slug: string): string => {
    const re = new RegExp(
      `<template data-variant="${slug}"[^>]*>([\\s\\S]*?)</template>`,
    );
    return variantsRaw.match(re)?.[1].trim() ?? "";
  };
  const templateName = "Locação de veículo (padrão)";
  await prisma.contractTemplate.upsert({
    where: { slug: slugify(templateName) },
    update: {
      name: templateName,
      bodyHtml,
      caucaoClauses: {
        FIXED: variantClause("caucao-fixo"),
        WEEKLY: variantClause("caucao-parcelado-semanal"),
        INSTALLMENTS: variantClause("caucao-parcelado-n"),
      },
    },
    create: {
      name: templateName,
      slug: slugify(templateName),
      bodyHtml,
      caucaoClauses: {
        FIXED: variantClause("caucao-fixo"),
        WEEKLY: variantClause("caucao-parcelado-semanal"),
        INSTALLMENTS: variantClause("caucao-parcelado-n"),
      },
      version: 1,
      active: true,
    },
  });
  console.log("Seeded base contract template");

  // Inspection requirements per vehicle type (photo slots). km is always
  // captured as a built-in field, so it is not listed here.
  const inspectionPhotosBySeedId: Record<number, string[]> = {
    1: [
      "Frente",
      "Traseira",
      "Lateral direita",
      "Lateral esquerda",
      "Painel / hodômetro",
      "Interior",
    ], // Carro
    2: [
      "Frente",
      "Traseira",
      "Lateral direita",
      "Lateral esquerda",
      "Painel / hodômetro",
    ], // Moto
    3: [
      "Frente",
      "Traseira",
      "Lateral direita",
      "Lateral esquerda",
      "Painel / hodômetro",
      "Interior",
    ], // Van
  };
  let reqCount = 0;
  for (const [seedId, labels] of Object.entries(inspectionPhotosBySeedId)) {
    const vehicleTypeId = typeIdBySeedId.get(Number(seedId));
    if (!vehicleTypeId) continue;
    for (let i = 0; i < labels.length; i++) {
      const label = labels[i];
      const key = slugify(label);
      await prisma.inspectionRequirement.upsert({
        where: { vehicleTypeId_key: { vehicleTypeId, key } },
        update: { label, kind: "PHOTO", position: i },
        create: {
          vehicleTypeId,
          kind: "PHOTO",
          key,
          label,
          required: true,
          position: i,
        },
      });
      reqCount++;
    }
  }
  console.log(`Seeded ${reqCount} inspection requirements`);

  // Default inspection cadence policy (singleton).
  const existingPolicy = await prisma.inspectionPolicy.findFirst();
  if (!existingPolicy) {
    await prisma.inspectionPolicy.create({ data: {} });
    console.log("Seeded default inspection policy");
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
