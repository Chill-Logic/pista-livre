import { createPrismaClient } from "../src/infra/db/prisma";
import type { Customer } from "../src/core/customers/customer.entity";
import type { Rental } from "../src/core/rentals/rental.entity";
import { container } from "../src/infra/container";

// Dados de DEMONSTRAÇÃO para o dev (`db:seed:demo`): preenche as telas que o
// seed básico deixa vazias — dívidas com pagamentos, fornecedores com
// vínculos, vistorias com fotos, propostas, assinaturas, reembolsos, débitos do
// cliente e cobranças fora do Asaas — em vários estados.
//
// Regras:
// - NUNCA em produção (recusa com NODE_ENV=production).
// - Nada de dado real: pessoas inventadas, e-mails em @demo.pistalivre.dev,
//   CPFs gerados (dígitos válidos, números aleatórios).
// - Passa pelos SERVICES do container (mesmas regras, cifra de PII e upload
//   no storage), não por INSERT cru — o que aparece é o que o sistema faria.
// - Nada toca gateway: cobranças no canal manual, assinatura sem envio ao
//   Clicksign, NF nenhuma.
// - Idempotente pelo marcador: se o 1º cliente demo existe, não faz nada
//   (para refazer, apague os dados demo antes).

const prisma = createPrismaClient();
const DEMO_DOMAIN = "demo.pistalivre.dev";

/** CPF com dígitos verificadores válidos (base aleatória). */
function fakeCpf(): string {
  const base = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10));
  const dv = (digits: number[]) => {
    const sum = digits.reduce((s, d, i) => s + d * (digits.length + 1 - i), 0);
    const r = (sum * 10) % 11;
    return r === 10 ? 0 : r;
  };
  const d1 = dv(base);
  const d2 = dv([...base, d1]);
  return [...base, d1, d2].join("");
}

/** PNG 1×1 (cinza) — "foto" de vistoria de demonstração. */
const PHOTO = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgYAAAAAMAAWgmWQ0AAAAASUVORK5CYII=",
  "base64",
);

/** PDF mínimo válido — anexo de demonstração. */
const PDF = Buffer.from(
  "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n",
);

const day = (offset: number) => {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};

const PEOPLE = [
  { name: "Carlos Demo Andrade", phone: "11988880001", profession: "Entregador" },
  { name: "Mariana Demo Souza", phone: "11988880002", profession: "Motorista de app" },
  { name: "João Demo Lima", phone: "11988880003", profession: "Entregador" },
];

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("seed-demo é só para desenvolvimento");
  }
  const marker = `demo1@${DEMO_DOMAIN}`;
  if (await prisma.customer.findUnique({ where: { email: marker } })) {
    console.log("Dados demo já existem — nada a fazer.");
    return;
  }
  const admin = await prisma.user.findUnique({ where: { email: "admin@pistalivre.dev" } });
  if (!admin) throw new Error("Rode `npm run db:seed` antes (falta o admin)");

  // ── Clientes ──────────────────────────────────────────────────────────────
  const customers: Customer[] = [];
  for (const [i, p] of PEOPLE.entries()) {
    customers.push(
      await container.customers.create({
        name: p.name,
        email: `demo${i + 1}@${DEMO_DOMAIN}`,
        phone: p.phone,
        document: fakeCpf(),
        profession: p.profession,
        nationality: "Brasileiro(a)",
        city: "São Paulo",
        state: "SP",
      }),
    );
  }
  console.log(`clientes: ${customers.length}`);

  // ── Locações (motos disponíveis do seed básico) ──────────────────────────
  const motos = await prisma.vehicle.findMany({
    where: { status: "AVAILABLE", category: { vehicleType: { slug: "moto" } } },
    orderBy: { plate: "asc" },
    take: 2,
  });
  if (motos.length < 2) throw new Error("Faltam motos disponíveis (rode `npm run db:seed`)");
  const rentals: Rental[] = [];
  for (const [i, moto] of motos.entries()) {
    rentals.push(
      await container.rentals.create({
        customerId: customers[i].id,
        vehicleId: moto.id,
        startDate: new Date(day(-45)),
        rate: i === 0 ? 450 : 90,
        ratePeriod: i === 0 ? "WEEKLY" : "DAILY",
        paymentMethod: "PIX",
        cautionType: "FIXED",
        cautionTotal: 600,
        status: "ACTIVE",
        notes: "Locação de demonstração",
        // The service parses with Zod (defaults fill the rest), like the v1 routes.
      } as never),
    );
  }
  console.log(`locações: ${rentals.length}`);

  // ── Cobranças fora do Asaas (paga, paga com falta, em aberto, vencida) ───
  const manual = (rental: Rental, amount: number, due: string, paid?: { value: number; at: string }) =>
    container.billing.createCharge({
      channel: "manual",
      rentalId: rental.id,
      customerId: rental.customer.id,
      method: "PIX",
      purpose: "RENT",
      amount,
      dueDate: due,
      description: "Aluguel (demo)",
      paidValue: paid?.value ?? null,
      paidAt: paid?.at ?? null,
    });
  await manual(rentals[0], 450, day(-28), { value: 450, at: day(-28) });
  await manual(rentals[0], 450, day(-21), { value: 400, at: day(-19) });
  await manual(rentals[0], 450, day(-7));
  await manual(rentals[0], 450, day(2));
  await container.billing.createCharge({
    channel: "manual",
    rentalId: rentals[0].id,
    customerId: rentals[0].customer.id,
    method: "PIX",
    purpose: "CAUTION",
    amount: 600,
    dueDate: day(-45),
    description: "Caução (demo)",
    paidValue: 600,
    paidAt: day(-44),
  });
  // Diária: pix recebidos (a baixa é derivada).
  for (const offset of [-3, -2, -1]) await manual(rentals[1], 90, day(offset));
  await container.rentReceipts.register({
    rentalId: rentals[1].id,
    amount: 150,
    receivedAt: day(-2),
    notes: "Pix (demo)",
    createdByUserId: admin.id,
  });
  console.log("cobranças manuais + pix recebido");

  // ── Fornecedores com vínculos ─────────────────────────────────────────────
  const rastreador = await container.suppliers.create({
    name: "Rastreador Demo",
    scope: "VEHICLE",
    monthlyAmount: 49.9,
  });
  const seguro = await container.suppliers.create({
    name: "Seguro Demo",
    scope: "VEHICLE",
    monthlyAmount: 120,
  });
  await container.suppliers.create({ name: "Contabilidade Demo", scope: "COMPANY", monthlyAmount: 600 });
  await container.suppliers.create({ name: "Aluguel do galpão (demo)", scope: "COMPANY", monthlyAmount: 1800, active: false });
  for (const moto of motos) {
    await container.suppliers.link(rastreador.id, moto.id, 49.9);
    await container.suppliers.link(seguro.id, moto.id, 135);
  }
  console.log("fornecedores: 4 (2 com vínculo)");

  // ── Dívidas da empresa ────────────────────────────────────────────────────
  const loan = await container.debts.create(
    {
      lenders: [{ type: "OTHER", name: "Sócio Demo" }],
      kind: "LOAN",
      principal: 5000,
      interestPercent: 2,
      interestPeriod: "MONTHLY",
      borrowedAt: new Date(day(-120)),
      dueDate: new Date(day(-90)),
      installments: 5,
      notes: "Empréstimo de demonstração",
    },
    admin.id,
  );
  for (const [n, offset] of [-90, -60, -30].entries()) {
    const payment = await container.debts.addPayment(
      { debtId: loan.id, amount: 1000 + n * 10, paidAt: new Date(day(offset)), notes: `Parcela ${n + 1} (demo)` },
      admin.id,
    );
    if (n === 0) {
      await container.documents.attach({
        ownerType: "DEBT_PAYMENT",
        ownerId: payment.id,
        filename: "comprovante-demo.pdf",
        contentType: "application/pdf",
        body: PDF,
      });
    }
  }
  await container.debts.create(
    {
      lenders: [{ type: "OTHER", name: "Banco Demo" }],
      kind: "FINANCING",
      vehicleId: motos[0].id,
      countsAsCost: true,
      principal: 24 * 520,
      borrowedAt: new Date(day(-200)),
      dueDate: new Date(day(-190)),
      installments: 24,
      notes: "Financiamento da moto (demo)",
    },
    admin.id,
  );
  const quitada = await container.debts.create(
    {
      lenders: [{ type: "OTHER", name: "Amigo Demo" }],
      kind: "OTHER",
      principal: 800,
      borrowedAt: new Date(day(-60)),
      dueDate: new Date(day(-30)),
      installments: 1,
    },
    admin.id,
  );
  await container.debts.addPayment(
    { debtId: quitada.id, amount: 800, paidAt: new Date(day(-30)) },
    admin.id,
  );
  console.log("dívidas: 3 (em dia/atrasada, financiamento, quitada)");

  // ── Débito do cliente ─────────────────────────────────────────────────────
  const avaria = await container.customerDebts.create(
    customers[0].id,
    {
      origin: "DAMAGES",
      description: "Retrovisor quebrado (demo)",
      amount: 280,
      incurredAt: day(-20),
      startsAt: day(-20),
    },
    admin.id,
  );
  await container.customerDebts.addPayment(avaria.id, { amount: 80, paidAt: day(-10), notes: "À vista (demo)" }, admin.id);
  console.log("débito do cliente: 1 (parcialmente pago)");

  // ── Vistorias com fotos ───────────────────────────────────────────────────
  for (const [i, rental] of rentals.entries()) {
    const vehicle = await container.vehicles.getById(rental.vehicle.id);
    const reqs = await container.inspectionRequirements.listByVehicleType(vehicle.type.id);
    await container.inspections.create({
      vehicleId: vehicle.id,
      rentalId: rental.id,
      type: "FULL",
      performedBy: i === 0 ? "LESSOR" : "LESSEE",
      performedByUserId: i === 0 ? admin.id : null,
      performedByCustomerId: i === 0 ? null : rental.customer.id,
      mileage: 12000 + i * 3500,
      notes: "Vistoria de demonstração",
      photos: reqs
        .filter((r) => r.kind === "PHOTO")
        .map((r) => ({ key: r.key, label: r.label, filename: `${r.key}.png`, contentType: "image/png", body: PHOTO })),
      checks: reqs.filter((r) => r.kind === "CHECK").map((r) => ({ key: r.key, label: r.label, value: true })),
    });
  }
  console.log("vistorias: 2 (com fotos)");

  // ── Reembolsos (pendente, recusado, pago por fora) ───────────────────────
  const reimb = (amount: number, reason: string) =>
    container.reimbursements.request({
      customerId: customers[0].id,
      rentalId: rentals[0].id,
      amount,
      reason,
      pixKey: `demo1@${DEMO_DOMAIN}`,
      pixKeyType: "EMAIL",
      pixOwnerName: PEOPLE[0].name,
    });
  await reimb(150, "Troca de óleo paga por mim (demo)");
  const rejected = await reimb(320, "Pneu traseiro (demo)");
  await container.reimbursements.reject(rejected.id, admin.id, "Faltou: Recibo — mande a nota da borracharia");
  const paid = await reimb(95, "Lâmpada e fusível (demo)");
  await container.reimbursements.markPaid(paid.id, admin.id, {
    paidAt: new Date(day(-1)),
    paidAmount: 95,
    note: "Pix pelo Inter (demo)",
  });
  console.log("reembolsos: 3 (pendente, recusado, pago)");

  // ── Propostas (emitida, aceita, recusada) + assinaturas ──────────────────
  const [template] = await container.proposalTemplates.listActive();
  const proposals = [];
  if (template) {
    for (const [i, name] of ["Pedro Demo Prospect", "Ana Demo Prospect", "Lucas Demo Prospect"].entries()) {
      const target = { leadId: null, recipient: { name, phone: `1197777000${i}`, email: null } };
      const inputs = {
        vehicleId: motos[0].id,
        rate: 450,
        ratePeriod: "WEEKLY",
        cautionTotal: 600,
        startDate: day(7),
        notes: null,
      };
      const { html } = await container.proposals.buildDraft({
        target,
        templateId: template.id,
        inputs,
        selectedClauses: template.clauses.map((c) => c.key),
      });
      proposals.push(
        await container.proposals.finalize({
          target,
          templateId: template.id,
          inputs,
          selectedClauses: template.clauses.map((c) => c.key),
          editedHtml: html,
        }),
      );
    }
    await container.proposals.markAccepted(proposals[1].id);
    await container.proposals.markRejected(proposals[2].id, "Achou o valor alto (demo)");
    console.log("propostas: 3 (emitida, aceita, recusada)");

    // Assinaturas sobre os PDFs das propostas — nada vai ao Clicksign.
    const signer = (name: string, email: string) => ({
      name,
      email,
      order: 1,
      role: "SIGN" as const,
      notify: "EMAIL" as const,
    });
    const draft = await container.signatureRequests.createForDocument({
      documentId: proposals[0].documentId!,
      name: "Proposta Pedro (demo)",
      createdByUserId: admin.id,
    });
    await container.signatureRequests.setSigners(draft.id, [signer("Pedro Demo Prospect", `pedro@${DEMO_DOMAIN}`)]);
    const signed = await container.signatureRequests.createForDocument({
      documentId: proposals[1].documentId!,
      name: "Proposta Ana (demo)",
      createdByUserId: admin.id,
    });
    await container.signatureRequests.setSigners(signed.id, [signer("Ana Demo Prospect", `ana@${DEMO_DOMAIN}`)]);
    await container.signatureRequests.confirmSignedManually(signed.id, admin.id);
    const canceled = await container.signatureRequests.createForDocument({
      documentId: proposals[2].documentId!,
      name: "Proposta Lucas (demo)",
      createdByUserId: admin.id,
    });
    await container.signatureRequests.cancel(canceled.id);
    console.log("assinaturas: 3 (rascunho com signatário, assinada à mão, cancelada)");
  } else {
    console.log("sem modelo de proposta ativo — pulando propostas/assinaturas");
  }

  console.log("Dados demo criados.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
