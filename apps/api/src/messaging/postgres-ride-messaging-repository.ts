import type { Pool } from "pg";
import type { TranslationProvider } from "./translation-provider.js";
import { retryDelaySeconds } from "../notifications/outbox.js";

export interface RideMessage {
  id: string;
  rideId: string;
  senderUserId: string;
  recipientUserId: string;
  originalBody: string;
  displayedBody: string;
  sourceLanguage: "tr" | "en" | "ar";
  targetLanguage: "tr" | "en" | "ar";
  translationStatus: "pending" | "ready" | "failed";
  createdAt: Date;
}

export class PostgresRideMessagingRepository {
  constructor(private readonly pool: Pool) {}

  async sendMessage(input: {
    rideId: string;
    authenticatedSenderId: string;
    body: string;
    idempotencyKey: string;
    now: Date;
    translator?: TranslationProvider;
  }): Promise<RideMessage> {
    const body = input.body.trim();
    if (!input.rideId.trim() || !input.authenticatedSenderId.trim() ||
      !body || body.length > 2000 || !input.idempotencyKey.trim() ||
      input.idempotencyKey.length > 128 || !Number.isFinite(input.now.getTime())) {
      throw new TypeError("Ride message command is invalid.");
    }

    const client = await this.pool.connect();
    let messageId = "";
    let recipientId = "";
    let sourceLanguage: "tr" | "en" | "ar" = "tr";
    let targetLanguage: "tr" | "en" | "ar" = "tr";
    let createdAt = input.now;
    let replayed = false;
    try {
      await client.query("BEGIN");
      const ride = await client.query<{
        passenger_user_id: string;
        driver_user_id: string | null;
      }>(
        "SELECT passenger_user_id::text, driver_user_id::text FROM rides WHERE id = $1 AND status IN ('accepted', 'driver_arrived', 'in_progress') FOR UPDATE",
        [input.rideId],
      );
      const row = ride.rows[0];
      if (!row || !row.driver_user_id) throw new Error("Messages are available only during an active assigned ride.");
      if (input.authenticatedSenderId === row.passenger_user_id) recipientId = row.driver_user_id;
      else if (input.authenticatedSenderId === row.driver_user_id) recipientId = row.passenger_user_id;
      else throw new Error("Only ride participants can send messages.");

      const existing = await client.query<{
        id: string;
        recipient_user_id: string;
        body: string;
        source_language: "tr" | "en" | "ar";
        target_language: "tr" | "en" | "ar";
        created_at: Date;
      }>(
        "SELECT m.id::text, m.recipient_user_id::text, m.body, m.source_language, recipient.preferred_language AS target_language, m.created_at FROM ride_messages m JOIN app_users recipient ON recipient.id = m.recipient_user_id WHERE m.ride_id = $1 AND m.sender_user_id = $2 AND m.idempotency_key = $3",
        [input.rideId, input.authenticatedSenderId, input.idempotencyKey],
      );
      if (existing.rows[0]) {
        const prior = existing.rows[0];
        if (prior.body !== body || prior.recipient_user_id !== recipientId) {
          throw new Error("Message idempotency key was already used with another payload.");
        }
        messageId = prior.id;
        recipientId = prior.recipient_user_id;
        sourceLanguage = prior.source_language;
        targetLanguage = prior.target_language;
        createdAt = prior.created_at;
        replayed = true;
      } else {
        const languages = await client.query<{
          sender_language: "tr" | "en" | "ar";
          recipient_language: "tr" | "en" | "ar";
        }>(
          "SELECT sender.preferred_language AS sender_language, recipient.preferred_language AS recipient_language FROM app_users sender JOIN app_users recipient ON recipient.id = $2 WHERE sender.id = $1 AND sender.is_active = true AND recipient.is_active = true",
          [input.authenticatedSenderId, recipientId],
        );
        const languageRow = languages.rows[0];
        if (!languageRow) throw new Error("Message participants are inactive.");
        sourceLanguage = languageRow.sender_language;
        targetLanguage = languageRow.recipient_language;

        const windowStartedAt = new Date(Math.floor(input.now.getTime() / 60_000) * 60_000);
        const rateLimit = await client.query(
          "INSERT INTO ride_message_rate_limits (sender_user_id, window_started_at, message_count, updated_at) VALUES ($1, $2, 1, now()) ON CONFLICT (sender_user_id, window_started_at) DO UPDATE SET message_count = ride_message_rate_limits.message_count + 1, updated_at = now() WHERE ride_message_rate_limits.message_count < 30 RETURNING message_count",
          [input.authenticatedSenderId, windowStartedAt],
        );
        if (rateLimit.rowCount !== 1) throw new Error("Message rate limit exceeded.");

        const inserted = await client.query<{ id: string; created_at: Date }>(
          "INSERT INTO ride_messages (ride_id, sender_user_id, recipient_user_id, body, source_language, idempotency_key, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id::text, created_at",
          [input.rideId, input.authenticatedSenderId, recipientId, body, sourceLanguage, input.idempotencyKey, input.now],
        );
        messageId = inserted.rows[0]?.id ?? "";
        createdAt = inserted.rows[0]?.created_at ?? input.now;
        if (!messageId) throw new Error("Message could not be stored.");

        if (sourceLanguage === targetLanguage) {
          await client.query(
            "INSERT INTO ride_message_translations (message_id, target_language, status, translated_body, provider_id, translated_at) VALUES ($1, $2, 'ready', $3, 'identity', $4)",
            [messageId, targetLanguage, body, input.now],
          );
        } else {
          await client.query(
            "INSERT INTO ride_message_translations (message_id, target_language, status) VALUES ($1, $2, 'pending')",
            [messageId, targetLanguage],
          );
        }

        const notificationVariables = JSON.stringify({ rideId: input.rideId, messageId });
        await client.query(
          "INSERT INTO notification_outbox (idempotency_key, recipient_user_id, channel, template_key, language, template_variables) VALUES ($1, $2, 'in_app', 'ride.message.new', $3, $4::jsonb) ON CONFLICT (idempotency_key) DO NOTHING",
          ["ride-message-inapp:" + messageId, recipientId, targetLanguage, notificationVariables],
        );
        await client.query(
          "INSERT INTO notification_outbox (idempotency_key, recipient_user_id, channel, template_key, language, template_variables) SELECT $1, $2, 'push', 'ride.message.new', $3, $4::jsonb WHERE NOT EXISTS (SELECT 1 FROM user_notification_preferences WHERE user_id = $2 AND channel = 'push' AND is_enabled = false) ON CONFLICT (idempotency_key) DO NOTHING",
          ["ride-message-push:" + messageId, recipientId, targetLanguage, notificationVariables],
        );
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }

    if (!replayed && sourceLanguage !== targetLanguage && input.translator) {
      try {
        const translated = await input.translator.translate({
          text: body,
          sourceLanguage,
          targetLanguage,
        });
        const translatedText = translated.translatedText.trim();
        if (!translatedText || translatedText.length > 2000 || !translated.providerId.trim()) {
          throw new Error("Translation provider response is invalid.");
        }
        await this.pool.query(
          "UPDATE ride_message_translations SET status = 'ready', translated_body = $3, provider_id = $4, translated_at = $5 WHERE message_id = $1 AND target_language = $2 AND status = 'pending'",
          [messageId, targetLanguage, translatedText, translated.providerId, input.now],
        );
      } catch {
        await this.pool.query(
          "UPDATE ride_message_translations SET status = 'failed' WHERE message_id = $1 AND target_language = $2 AND status = 'pending'",
          [messageId, targetLanguage],
        );
      }
    }

    const result = await this.pool.query<{
      translated_body: string | null;
      translation_status: "pending" | "ready" | "failed";
    }>(
      "SELECT translated_body, status::text AS translation_status FROM ride_message_translations WHERE message_id = $1 AND target_language = $2",
      [messageId, targetLanguage],
    );
    const translation = result.rows[0];
    return {
      id: messageId,
      rideId: input.rideId,
      senderUserId: input.authenticatedSenderId,
      recipientUserId: recipientId,
      originalBody: body,
      displayedBody: translation?.translated_body ?? body,
      sourceLanguage,
      targetLanguage,
      translationStatus: translation?.translation_status ?? "pending",
      createdAt,
    };
  }

  async deliverPendingTranslations(
    now: Date,
    provider: TranslationProvider,
    batchSize = 25,
  ): Promise<number> {
    if (!Number.isFinite(now.getTime()) || !Number.isInteger(batchSize) ||
      batchSize < 1 || batchSize > 100) {
      throw new TypeError("Translation worker batch is invalid.");
    }
    const client = await this.pool.connect();
    let claimed: Array<{
      id: string;
      message_id: string;
      target_language: "tr" | "en" | "ar";
      source_language: "tr" | "en" | "ar";
      body: string;
      attempt_count: number;
      max_attempts: number;
    }>;
    try {
      await client.query("BEGIN");
      const result = await client.query<{
        id: string;
        message_id: string;
        target_language: "tr" | "en" | "ar";
        source_language: "tr" | "en" | "ar";
        body: string;
        attempt_count: number;
        max_attempts: number;
      }>(
        "WITH claimed AS (SELECT t.id FROM ride_message_translations t WHERE t.status IN ('pending', 'failed') AND t.next_attempt_at <= $1 AND (t.locked_at IS NULL OR t.locked_at < $1 - interval '5 minutes') AND t.attempt_count < t.max_attempts ORDER BY t.created_at ASC FOR UPDATE SKIP LOCKED LIMIT $2), locked AS (UPDATE ride_message_translations t SET locked_at = $1, attempt_count = t.attempt_count + 1 FROM claimed c WHERE t.id = c.id RETURNING t.id::text, t.message_id::text, t.target_language, t.attempt_count, t.max_attempts) SELECT l.id, l.message_id, l.target_language, m.source_language, m.body, l.attempt_count, l.max_attempts FROM locked l JOIN ride_messages m ON m.id = l.message_id",
        [now, batchSize],
      );
      claimed = result.rows;
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }

    let translatedCount = 0;
    for (const item of claimed) {
      try {
        const result = await provider.translate({
          text: item.body,
          sourceLanguage: item.source_language,
          targetLanguage: item.target_language,
        });
        const translatedText = result.translatedText.trim();
        if (!translatedText || translatedText.length > 2000 || !result.providerId.trim()) {
          throw new Error("Translation provider response is invalid.");
        }
        await this.pool.query(
          "UPDATE ride_message_translations SET status = 'ready', translated_body = $2, provider_id = $3, translated_at = $4, locked_at = NULL WHERE id = $1 AND locked_at = $4",
          [item.id, translatedText, result.providerId, now],
        );
        translatedCount += 1;
      } catch {
        const exhausted = item.attempt_count >= item.max_attempts;
        const nextAttempt = new Date(now.getTime() +
          retryDelaySeconds(item.attempt_count) * 1000);
        await this.pool.query(
          "UPDATE ride_message_translations SET status = 'failed', locked_at = NULL, next_attempt_at = $2 WHERE id = $1 AND locked_at = $3",
          [item.id, nextAttempt, now],
        );
        if (exhausted) {
          // The attempt counter prevents any further claims after the configured limit.
        }
      }
    }
    return translatedCount;
  }

  async getMessages(input: {
    rideId: string;
    authenticatedUserId: string;
    limit?: number;
  }): Promise<RideMessage[]> {
    const limit = input.limit ?? 50;
    if (!input.rideId.trim() || !input.authenticatedUserId.trim() ||
      !Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new TypeError("Ride message query is invalid.");
    }
    const participant = await this.pool.query(
      "SELECT 1 FROM rides WHERE id = $1 AND (passenger_user_id = $2 OR driver_user_id = $2)",
      [input.rideId, input.authenticatedUserId],
    );
    if (participant.rowCount !== 1) throw new Error("Only ride participants can read messages.");

    const result = await this.pool.query<{
      id: string;
      ride_id: string;
      sender_user_id: string;
      recipient_user_id: string;
      body: string;
      source_language: "tr" | "en" | "ar";
      target_language: "tr" | "en" | "ar";
      translated_body: string | null;
      translation_status: "pending" | "ready" | "failed";
      preferred_language: "tr" | "en" | "ar";
      created_at: Date;
    }>(
      "SELECT m.id::text, m.ride_id::text, m.sender_user_id::text, m.recipient_user_id::text, m.body, m.source_language, u.preferred_language AS target_language, t.translated_body, COALESCE(t.status::text, 'pending') AS translation_status, u.preferred_language, m.created_at FROM ride_messages m JOIN app_users u ON u.id = $2 LEFT JOIN ride_message_translations t ON t.message_id = m.id AND t.target_language = u.preferred_language WHERE m.ride_id = $1 ORDER BY m.created_at DESC, m.id DESC LIMIT $3",
      [input.rideId, input.authenticatedUserId, limit],
    );
    return result.rows.reverse().map((row) => ({
      id: row.id,
      rideId: row.ride_id,
      senderUserId: row.sender_user_id,
      recipientUserId: row.recipient_user_id,
      originalBody: row.body,
      displayedBody: row.translated_body ?? row.body,
      sourceLanguage: row.source_language,
      targetLanguage: row.preferred_language,
      translationStatus: row.translation_status,
      createdAt: row.created_at,
    }));
  }
}
