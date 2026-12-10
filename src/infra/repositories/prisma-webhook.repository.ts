import { Prisma, type PrismaClient } from "@prisma/client";
import {
  WEBHOOK_CLAIM_LEASE_MS,
  type RecordWebhookData,
  type WebhookRecord,
  type WebhookRepository,
} from "@/core/webhooks/webhook.repository";

export class PrismaWebhookRepository implements WebhookRepository {
  constructor(private readonly db: PrismaClient) {}

  async record(data: RecordWebhookData): Promise<WebhookRecord> {
    const now = new Date();
    try {
      const row = await this.db.webhookEvent.create({
        data: {
          provider: data.provider,
          eventId: data.eventId,
          eventType: data.eventType,
          payload: data.payload as Prisma.InputJsonValue,
          claimedAt: now,
        },
      });
      return {
        id: row.id,
        provider: row.provider,
        eventId: row.eventId,
        isNew: true,
      };
    } catch (error) {
      // Redelivery: the (provider, eventId) unique constraint fired.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        return this.reclaim(data, now);
      }
      throw error;
    }
  }

  /**
   * Re-claim an existing event when the previous attempt FAILED or died while
   * RECEIVED (lease expired). The conditional `updateMany` is the lock: Postgres
   * re-checks the WHERE after a concurrent writer commits, so only one retry
   * sees count = 1. Same rule as `isReclaimable`.
   */
  private async reclaim(data: RecordWebhookData, now: Date): Promise<WebhookRecord> {
    const where = {
      provider_eventId: { provider: data.provider, eventId: data.eventId },
    };
    const staleBefore = new Date(now.getTime() - WEBHOOK_CLAIM_LEASE_MS);
    const { count } = await this.db.webhookEvent.updateMany({
      where: {
        provider: data.provider,
        eventId: data.eventId,
        OR: [
          { status: "FAILED" },
          {
            status: "RECEIVED",
            processedAt: null,
            OR: [{ claimedAt: null }, { claimedAt: { lt: staleBefore } }],
          },
        ],
      },
      data: {
        status: "RECEIVED",
        claimedAt: now,
        processedAt: null,
        error: null,
        attempts: { increment: 1 },
      },
    });
    const existing = await this.db.webhookEvent.findUniqueOrThrow({ where });
    return {
      id: existing.id,
      provider: existing.provider,
      eventId: existing.eventId,
      isNew: count === 1,
    };
  }

  async markProcessed(id: string): Promise<void> {
    await this.db.webhookEvent.update({
      where: { id },
      data: { status: "PROCESSED", processedAt: new Date() },
    });
  }

  async markIgnored(id: string): Promise<void> {
    await this.db.webhookEvent.update({
      where: { id },
      data: { status: "IGNORED", processedAt: new Date() },
    });
  }

  async markFailed(id: string, error: string): Promise<void> {
    await this.db.webhookEvent.update({
      where: { id },
      data: { status: "FAILED", error, processedAt: new Date() },
    });
  }
}
