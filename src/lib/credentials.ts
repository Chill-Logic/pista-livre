import bcrypt from "bcryptjs";
import { z } from "zod";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { ForbiddenError } from "@/core/shared/errors";
import {
  clearRateLimit,
  peekRateLimit,
  recordFailure,
} from "@/lib/rate-limit";

export const staffCredentialsSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

// Login lockout: 5 wrong attempts per identifier lock it for 15 min. The
// customer's initial password is their CPF, so brute force must have a brake.
export const LOGIN_LIMIT = {
  limit: 5,
  windowMs: 15 * 60_000,
  blockMs: 15 * 60_000,
};

export const customerCredentialsSchema = z.object({
  identifier: z.string().min(1),
  password: z.string().min(1),
});

export interface VerifiedStaff {
  id: string;
  name: string;
  email: string;
  role: string;
}

/**
 * Staff e-mail + password check, shared by the Auth.js provider (cookie) and the
 * SPA's Bearer login (`/api/v1/auth/login`) — one lockout counter for both, so
 * the second door isn't a way around the brake. Returns null on any failure
 * (unknown e-mail, wrong password or locked out) without telling which.
 */
export async function verifyStaffCredentials(
  raw: unknown,
): Promise<VerifiedStaff | null> {
  const parsed = staffCredentialsSchema.safeParse(raw);
  if (!parsed.success) return null;

  const rlKey = `login:staff:${parsed.data.email.toLowerCase()}`;
  if (peekRateLimit(rlKey)) return null; // locked out

  const user = await prisma.user.findUnique({
    where: { email: parsed.data.email },
  });
  if (!user) {
    recordFailure(rlKey, LOGIN_LIMIT);
    return null;
  }

  const valid = await bcrypt.compare(parsed.data.password, user.passwordHash);
  if (!valid) {
    recordFailure(rlKey, LOGIN_LIMIT);
    return null;
  }

  clearRateLimit(rlKey);
  await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
  });

  return { id: user.id, name: user.name, email: user.email, role: user.role };
}

/**
 * One lockout counter per PERSON: a CPF typed with or without the mask
 * ("123.456.789-00" × "12345678900") must hit the same key, or each spelling
 * would get its own 5 tries — and the initial password is the CPF itself.
 */
function lockoutIdentity(identifier: string): string {
  const value = identifier.trim().toLowerCase();
  if (value.includes("@")) return value;
  const digits = value.replace(/\D/g, "");
  return digits || value;
}

export interface VerifiedCustomer {
  id: string;
  name: string;
  email: string;
}

/**
 * Portal login (e-mail OR CPF; initial password = the CPF), shared by the
 * Auth.js `customer` provider and `/api/v1/auth/customer/login` — same lockout
 * counter for both doors.
 */
export async function verifyCustomerCredentials(
  raw: unknown,
): Promise<VerifiedCustomer | null> {
  const parsed = customerCredentialsSchema.safeParse(raw);
  if (!parsed.success) return null;

  const rlKey = `login:customer:${lockoutIdentity(parsed.data.identifier)}`;
  if (peekRateLimit(rlKey)) return null; // locked out

  const customer = await container.customers.login(
    parsed.data.identifier,
    parsed.data.password,
  );
  if (!customer) {
    recordFailure(rlKey, LOGIN_LIMIT);
    return null;
  }

  clearRateLimit(rlKey);
  const denial = await portalAccessDenial(customer.id);
  if (denial) throw new ForbiddenError(denial);
  return { id: customer.id, name: customer.name, email: customer.email };
}

/**
 * Who may use the customer portal (decided with the owner on 2026-12-22):
 * only who has a rental, and not suspended by the team. A sign-up through
 * the site alone (as the fake ones of that day) never gets in.
 */
export async function portalAccessDenial(customerId: string): Promise<string | null> {
  const row = await prisma.customer.findUnique({
    where: { id: customerId },
    select: { portalBlockedAt: true, _count: { select: { rentals: true } } },
  });
  if (!row) return "Acesso indisponível.";
  if (row.portalBlockedAt) return "Seu acesso ao portal está suspenso. Fale com a gente pelo WhatsApp.";
  if (row._count.rentals === 0) {
    return "O portal abre quando a sua locação começar. Qualquer dúvida, fale com a gente pelo WhatsApp.";
  }
  return null;
}

export interface VerifiedPartner {
  id: string;
  name: string;
  email: string;
}

/**
 * app.parceiro login (e-mail + password set by the staff), with the same
 * lockout as the other doors: 5 wrong tries lock that e-mail for 15 min. An
 * inactive partner or one without access fails like a wrong password.
 */
export async function verifyPartnerCredentials(raw: unknown): Promise<VerifiedPartner | null> {
  const parsed = staffCredentialsSchema.safeParse(raw);
  if (!parsed.success) return null;

  const rlKey = `login:partner:${parsed.data.email.toLowerCase()}`;
  if (peekRateLimit(rlKey)) return null; // locked out

  const partner = await container.partners.login(parsed.data.email, parsed.data.password);
  if (!partner) {
    recordFailure(rlKey, LOGIN_LIMIT);
    return null;
  }
  clearRateLimit(rlKey);
  return { id: partner.id, name: partner.name, email: partner.email };
}
