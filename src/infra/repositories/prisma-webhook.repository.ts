import { Prisma, type PrismaClient } from "@prisma/client";
import type {
  RecordWebhookData,
  WebhookRecord,
  WebhookRepository,
} from "@/core/webhooks/webhook.repository";

export class PrismaWebhookRepository implements WebhookRepository {
  constructor(private readonly db: PrismaClient) {}

  async record(data: RecordWebhookData): Promise<WebhookRecord> {
    try {
      const row = await this.db.webhookEvent.create({
        data: {
          provider: data.provider,
          eventId: data.eventId,
          eventType: data.eventType,
          payload: data.payload as Prisma.InputJsonValue,
        },
      });
      return {
        id: row.id,
        provider: row.provider,
        eventId: row.eventId,
        isNew: true,
      };
    } catch (error) {
      // Duplicate delivery: the (provider, eventId) unique constraint fired.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        const existing = await this.db.webhookEvent.findUniqueOrThrow({
          where: {
            provider_eventId: {
              provider: data.provider,
              eventId: data.eventId,
            },
          },
        });
        return {
          id: existing.id,
          provider: existing.provider,
          eventId: existing.eventId,
          isNew: false,
        };
      }
      throw error;
    }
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
