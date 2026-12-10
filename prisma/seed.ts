import { createPrismaClient } from "../src/infra/db/prisma";
import bcrypt from "bcryptjs";
import { slugify } from "../src/core/shared/slug";
import { seedConfig } from "./seed-config";

// Dev/demo seed: config (via seedConfig) + admin de teste + marcas/modelos e
// veículos de exemplo. Em produção rode apenas `db:seed:config` (sem demo).

const prisma = createPrismaClient();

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

  const { categoryIdBySeedId } = await seedConfig(prisma);

  // Demo: brands/models (find-or-create) + sample vehicles.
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
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
