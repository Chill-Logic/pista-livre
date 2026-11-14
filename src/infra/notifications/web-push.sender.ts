import webpush from "web-push";
import type { PushMessage, PushSubscriptionRecord } from "@/core/notifications/notification.entity";
import type { PushSender } from "@/core/ports/push-sender.port";

/**
 * Web Push with VAPID keys (works on Android, desktop browsers and the iPhone
 * with the app installed on the home screen, iOS 16.4+). 404/410 from the
 * push service = the device dropped the subscription.
 */
export class WebPushSender implements PushSender {
  constructor(
    readonly publicKey: string,
    private readonly privateKey: string,
    private readonly subject: string,
  ) {}

  async send(subscription: PushSubscriptionRecord, message: PushMessage): Promise<"ok" | "gone" | "failed"> {
    try {
      await webpush.sendNotification(
        { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
        JSON.stringify(message),
        {
          vapidDetails: { subject: this.subject, publicKey: this.publicKey, privateKey: this.privateKey },
          // A notice older than a day is noise.
          TTL: 24 * 60 * 60,
          urgency: "normal",
        },
      );
      return "ok";
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) return "gone";
      console.warn(`[push] falhou (${status ?? "?"}): ${String((error as Error).message ?? error)}`);
      return "failed";
    }
  }
}
