export type NotificationChannel = "push" | "in_app" | "email" | "sms";
export type NotificationLanguage = "tr" | "en" | "ar";

export interface NotificationCommand {
  idempotencyKey: string;
  recipientUserId: string;
  channel: NotificationChannel;
  templateKey: string;
  language: NotificationLanguage;
  variables: Readonly<Record<string, string | number>>;
}

export interface NotificationDelivery {
  providerId: string;
  providerMessageId?: string;
}

export interface NotificationProvider {
  send(command: NotificationCommand): Promise<NotificationDelivery>;
}

export function validateNotification(command: NotificationCommand): void {
  if (!command.idempotencyKey.trim() || command.idempotencyKey.length > 128 ||
    !command.recipientUserId.trim() ||
    !/^[a-z][a-z0-9_.-]{1,79}$/.test(command.templateKey)) {
    throw new TypeError("Notification identity or template is invalid.");
  }
  if (!["push", "in_app", "email", "sms"].includes(command.channel)) {
    throw new TypeError("Notification channel is invalid.");
  }
  for (const [key, value] of Object.entries(command.variables)) {
    if (!/^[a-z][a-zA-Z0-9_]{0,39}$/.test(key) ||
      (typeof value === "string" && value.length > 500) ||
      (typeof value === "number" && !Number.isFinite(value))) {
      throw new TypeError("Notification template variables are invalid.");
    }
  }
}

export function retryDelaySeconds(attempt: number): number {
  if (!Number.isInteger(attempt) || attempt < 1) {
    throw new RangeError("Attempt number must be a positive integer.");
  }
  return Math.min(3600, 15 * 2 ** Math.min(attempt - 1, 8));
}

export async function deliverNotification(
  command: NotificationCommand,
  provider: NotificationProvider,
): Promise<NotificationDelivery> {
  validateNotification(command);
  const result = await provider.send(command);
  if (!result.providerId.trim()) {
    throw new Error("Notification provider returned no provider identity.");
  }
  return Object.freeze({ ...result });
}
