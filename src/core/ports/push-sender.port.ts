import type { PushMessage, PushSubscriptionRecord } from "@/core/notifications/notification.entity";

/**
 * Delivers a push to one device (Web Push). "gone" = the device dropped the
 * subscription (uninstalled, permission revoked): the caller forgets it.
 */
export interface PushSender {
  /** The public key the browser subscribes with. */
  readonly publicKey: string;
  send(subscription: PushSubscriptionRecord, message: PushMessage): Promise<"ok" | "gone" | "failed">;
}
