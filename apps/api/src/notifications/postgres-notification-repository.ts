import type { Pool } from "pg";

export interface UserNotification {
  id: string;
  templateKey: string;
  language: "tr" | "en" | "ar";
  templateVariables: Record<string, unknown>;
  createdAt: Date;
  readAt: Date | null;
}

export class PostgresNotificationRepository {
  constructor(private readonly pool: Pool) {}

  async deliverInAppNotifications(now: Date, batchSize = 100): Promise<number> {
    if (!Number.isFinite(now.getTime()) || !Number.isInteger(batchSize) ||
      batchSize < 1 || batchSize > 500) {
      throw new TypeError("Notification worker batch is invalid.");
    }
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query<{ id: string }>(
        "WITH claimed AS (SELECT id FROM notification_outbox WHERE channel = 'in_app' AND ((status = 'pending' AND next_attempt_at <= $1) OR (status = 'processing' AND locked_at < $1 - interval '5 minutes')) ORDER BY created_at ASC FOR UPDATE SKIP LOCKED LIMIT $2), locked AS (UPDATE notification_outbox n SET status = 'processing', locked_at = $1, attempt_count = attempt_count + 1 FROM claimed c WHERE n.id = c.id RETURNING n.id, n.recipient_user_id, n.template_key, n.language, n.template_variables, n.created_at), delivered AS (INSERT INTO user_notifications (id, user_id, template_key, language, template_variables, created_at) SELECT id, recipient_user_id, template_key, language, template_variables, created_at FROM locked ON CONFLICT (id) DO NOTHING RETURNING id) UPDATE notification_outbox n SET status = 'sent', locked_at = NULL, sent_at = $1, provider_id = 'native-inbox' FROM locked l WHERE n.id = l.id RETURNING n.id::text",
        [now, batchSize],
      );
      await client.query("COMMIT");
      return result.rowCount ?? 0;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async registerDeviceToken(input: {
    userId: string;
    platform: "android" | "ios";
    token: string;
    now: Date;
  }): Promise<void> {
    if (!input.userId.trim() || !input.token.trim() || input.token.length < 32 ||
      input.token.length > 4096 || !Number.isFinite(input.now.getTime())) {
      throw new TypeError("Push device token registration is invalid.");
    }
    await this.pool.query(
      "INSERT INTO device_push_tokens (user_id, platform, token, created_at, updated_at, revoked_at) VALUES ($1, $2, $3, $4, $4, NULL) ON CONFLICT (token) DO UPDATE SET user_id = EXCLUDED.user_id, platform = EXCLUDED.platform, updated_at = EXCLUDED.updated_at, revoked_at = NULL",
      [input.userId, input.platform, input.token, input.now],
    );
  }

  async revokeDeviceToken(input: {
    userId: string;
    token: string;
    now: Date;
  }): Promise<boolean> {
    if (!input.userId.trim() || !input.token.trim() || !Number.isFinite(input.now.getTime())) {
      throw new TypeError("Push device token revocation is invalid.");
    }
    const result = await this.pool.query(
      "UPDATE device_push_tokens SET revoked_at = COALESCE(revoked_at, $3), updated_at = $3 WHERE user_id = $1 AND token = $2 AND revoked_at IS NULL",
      [input.userId, input.token, input.now],
    );
    return result.rowCount === 1;
  }

  async getInbox(userId: string, limit = 30): Promise<UserNotification[]> {
    if (!userId.trim() || !Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new TypeError("Notification inbox query is invalid.");
    }
    const result = await this.pool.query<{
      id: string;
      template_key: string;
      language: "tr" | "en" | "ar";
      template_variables: Record<string, unknown>;
      created_at: Date;
      read_at: Date | null;
    }>(
      "SELECT id::text, template_key, language, template_variables, created_at, read_at FROM user_notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2",
      [userId, limit],
    );
    return result.rows.map((row) => ({
      id: row.id,
      templateKey: row.template_key,
      language: row.language,
      templateVariables: row.template_variables,
      createdAt: row.created_at,
      readAt: row.read_at,
    }));
  }

  async markRead(userId: string, notificationId: string, now: Date): Promise<boolean> {
    if (!userId.trim() || !notificationId.trim() || !Number.isFinite(now.getTime())) {
      throw new TypeError("Notification read command is invalid.");
    }
    const result = await this.pool.query(
      "UPDATE user_notifications SET read_at = COALESCE(read_at, $3) WHERE id = $1 AND user_id = $2",
      [notificationId, userId, now],
    );
    return result.rowCount === 1;
  }
}
