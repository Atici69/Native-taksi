import { randomBytes } from "node:crypto";
import type { Pool } from "pg";

export type CampaignAudience = "all" | "passenger" | "driver";

export interface CampaignDraftInput {
  code: string;
  title: string;
  description: string;
  terms: string;
  imageUrl?: string;
  audience: CampaignAudience;
  startsAt: Date;
  endsAt: Date;
}

export class PostgresCampaignReferralRepository {
  constructor(private readonly pool: Pool) {}

  async createDraft(input: CampaignDraftInput, authenticatedOperationsId: string): Promise<string> {
    const code = input.code.trim().toUpperCase();
    if (!/^[A-Z0-9_-]{3,40}$/.test(code) || !input.title.trim() ||
      input.title.length > 120 || !input.description.trim() || input.description.length > 2000 ||
      input.terms.length > 5000 || !["all", "passenger", "driver"].includes(input.audience) ||
      !Number.isFinite(input.startsAt.getTime()) || !Number.isFinite(input.endsAt.getTime()) ||
      input.endsAt <= input.startsAt ||
      (input.imageUrl !== undefined && !input.imageUrl.startsWith("https://"))) {
      throw new TypeError("Campaign draft is invalid.");
    }
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const actor = await client.query(
        "SELECT 1 FROM user_roles WHERE user_id = $1 AND role IN ('operations', 'system_admin') LIMIT 1",
        [authenticatedOperationsId],
      );
      if (actor.rowCount !== 1) throw new Error("Forbidden: campaign administration requires operations permission.");
      const result = await client.query<{ id: string }>(
        "INSERT INTO campaigns (code, title, description, terms, image_url, audience, starts_at, ends_at, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id::text",
        [code, input.title.trim(), input.description.trim(), input.terms, input.imageUrl ?? null, input.audience, input.startsAt, input.endsAt, authenticatedOperationsId],
      );
      const id = result.rows[0]?.id;
      if (!id) throw new Error("Campaign draft could not be created.");
      await client.query(
        "INSERT INTO audit_events (actor_user_id, event_type, entity_type, entity_id, event_data) VALUES ($1, 'campaign.draft_created', 'campaign', $2, jsonb_build_object('code', $3::text))",
        [authenticatedOperationsId, id, code],
      );
      await client.query("COMMIT");
      return id;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async approveCampaign(campaignId: string, authenticatedOperationsId: string, now: Date): Promise<void> {
    await this.transitionCampaign({
      campaignId,
      authenticatedOperationsId,
      now,
      sql: "UPDATE campaigns SET status = 'approved', approved_by = $2, approved_at = $3 WHERE id = $1 AND status = 'draft'",
      eventType: "campaign.approved",
      parameters: [campaignId, authenticatedOperationsId, now],
    });
  }

  async publishCampaign(campaignId: string, authenticatedOperationsId: string, now: Date): Promise<void> {
    await this.transitionCampaign({
      campaignId,
      authenticatedOperationsId,
      now,
      sql: "UPDATE campaigns SET status = 'active', published_at = $2 WHERE id = $1 AND status = 'approved' AND ends_at > $2",
      eventType: "campaign.published",
      parameters: [campaignId, now],
    });
  }

  async pauseCampaign(campaignId: string, authenticatedOperationsId: string, now: Date): Promise<void> {
    await this.transitionCampaign({
      campaignId,
      authenticatedOperationsId,
      now,
      sql: "UPDATE campaigns SET status = 'paused' WHERE id = $1 AND status = 'active'",
      eventType: "campaign.paused",
      parameters: [campaignId],
    });
  }

  async listActiveCampaigns(input: {
    authenticatedUserId: string;
    audienceRole: "passenger" | "driver";
    now: Date;
  }): Promise<Array<{
    id: string;
    code: string;
    title: string;
    description: string;
    terms: string;
    imageUrl: string | null;
    startsAt: Date;
    endsAt: Date;
  }>> {
    if (!input.authenticatedUserId.trim() || !Number.isFinite(input.now.getTime())) {
      throw new TypeError("Campaign list query is invalid.");
    }
    const result = await this.pool.query<{
      id: string;
      code: string;
      title: string;
      description: string;
      terms: string;
      image_url: string | null;
      starts_at: Date;
      ends_at: Date;
    }>(
      "SELECT id::text, code, title, description, terms, image_url, starts_at, ends_at FROM campaigns WHERE status = 'active' AND starts_at <= $1 AND ends_at > $1 AND audience IN ('all', $2) ORDER BY starts_at DESC",
      [input.now, input.audienceRole],
    );
    return result.rows.map((row) => ({
      id: row.id,
      code: row.code,
      title: row.title,
      description: row.description,
      terms: row.terms,
      imageUrl: row.image_url,
      startsAt: row.starts_at,
      endsAt: row.ends_at,
    }));
  }

  async claimCampaign(input: {
    campaignId: string;
    authenticatedUserId: string;
    audienceRoles: readonly ("passenger" | "driver")[];
    now: Date;
  }): Promise<{ claimId: string; replayed: boolean }> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const campaign = await client.query(
        "SELECT 1 FROM campaigns WHERE id = $1 AND status = 'active' AND starts_at <= $2 AND ends_at > $2 AND (audience = 'all' OR audience = ANY($3::campaign_audience[])) FOR UPDATE",
        [input.campaignId, input.now, input.audienceRoles],
      );
      if (campaign.rowCount !== 1) throw new Error("Campaign is not active or not available to this account.");
      const existing = await client.query<{ id: string }>(
        "SELECT id::text FROM campaign_claims WHERE campaign_id = $1 AND user_id = $2",
        [input.campaignId, input.authenticatedUserId],
      );
      if (existing.rows[0]) {
        await client.query("COMMIT");
        return { claimId: existing.rows[0].id, replayed: true };
      }
      const inserted = await client.query<{ id: string }>(
        "INSERT INTO campaign_claims (campaign_id, user_id, claimed_at) VALUES ($1, $2, $3) RETURNING id::text",
        [input.campaignId, input.authenticatedUserId, input.now],
      );
      const claimId = inserted.rows[0]?.id;
      if (!claimId) throw new Error("Campaign claim could not be recorded.");
      await client.query(
        "INSERT INTO audit_events (actor_user_id, event_type, entity_type, entity_id, event_data, occurred_at) VALUES ($1, 'campaign.claimed', 'campaign_claim', $2, jsonb_build_object('campaignId', $3::text), $4)",
        [input.authenticatedUserId, claimId, input.campaignId, input.now],
      );
      await client.query("COMMIT");
      return { claimId, replayed: false };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async getReferralCode(authenticatedUserId: string): Promise<string> {
    if (!authenticatedUserId.trim()) throw new TypeError("Referral account is required.");
    const existing = await this.pool.query<{ code: string }>(
      "SELECT code FROM user_referral_codes WHERE user_id = $1",
      [authenticatedUserId],
    );
    if (existing.rows[0]) return existing.rows[0].code;

    for (let attempt = 0; attempt < 3; attempt++) {
      const code = randomBytes(8).toString("hex").slice(0, 12).toUpperCase();
      try {
        const inserted = await this.pool.query<{ code: string }>(
          "INSERT INTO user_referral_codes (user_id, code) VALUES ($1, $2) ON CONFLICT (user_id) DO NOTHING RETURNING code",
          [authenticatedUserId, code],
        );
        if (inserted.rows[0]) return inserted.rows[0].code;
        const raced = await this.pool.query<{ code: string }>(
          "SELECT code FROM user_referral_codes WHERE user_id = $1",
          [authenticatedUserId],
        );
        if (raced.rows[0]) return raced.rows[0].code;
      } catch (error) {
        if (attempt === 2) throw error;
      }
    }
    throw new Error("Referral code could not be generated.");
  }

  async attributeReferral(input: {
    authenticatedInviteeId: string;
    referralCode: string;
    now: Date;
  }): Promise<string> {
    const code = input.referralCode.trim().toUpperCase();
    if (!input.authenticatedInviteeId.trim() || !/^[A-Z0-9]{6,20}$/.test(code) ||
      !Number.isFinite(input.now.getTime())) {
      throw new TypeError("Referral attribution is invalid.");
    }
    const result = await this.pool.query<{ id: string }>(
      "INSERT INTO referral_attributions (inviter_user_id, invitee_user_id, referral_code, attributed_at) SELECT c.user_id, $1, c.code, $3 FROM user_referral_codes c JOIN app_users inviter ON inviter.id = c.user_id AND inviter.is_active = true JOIN app_users invitee ON invitee.id = $1 AND invitee.is_active = true WHERE c.code = $2 AND c.user_id <> $1 RETURNING id::text",
      [input.authenticatedInviteeId, code, input.now],
    );
    const id = result.rows[0]?.id;
    if (!id) throw new Error("Referral code is invalid, self-referral, or already attributed.");
    return id;
  }

  async reviewReferral(input: {
    referralId: string;
    authenticatedOperationsId: string;
    decision: "qualified" | "rejected";
    now: Date;
  }): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const actor = await client.query(
        "SELECT 1 FROM user_roles WHERE user_id = $1 AND role IN ('operations', 'system_admin') LIMIT 1",
        [input.authenticatedOperationsId],
      );
      if (actor.rowCount !== 1) throw new Error("Forbidden: referral review requires operations permission.");
      const updated = await client.query(
        "UPDATE referral_attributions SET status = $2, qualified_at = CASE WHEN $2 = 'qualified' THEN $3 ELSE NULL END, reviewed_by = $4, reviewed_at = $3 WHERE id = $1 AND status = 'pending'",
        [input.referralId, input.decision, input.now, input.authenticatedOperationsId],
      );
      if (updated.rowCount !== 1) throw new Error("Referral attribution is not pending.");
      await client.query(
        "INSERT INTO audit_events (actor_user_id, event_type, entity_type, entity_id, event_data, occurred_at) VALUES ($1, 'referral.reviewed', 'referral_attribution', $2, jsonb_build_object('decision', $3::text), $4)",
        [input.authenticatedOperationsId, input.referralId, input.decision, input.now],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  private async transitionCampaign(input: {
    campaignId: string;
    authenticatedOperationsId: string;
    now: Date;
    sql: string;
    eventType: string;
    parameters: unknown[];
  }): Promise<void> {
    if (!input.campaignId.trim() || !input.authenticatedOperationsId.trim() ||
      !Number.isFinite(input.now.getTime())) throw new TypeError("Campaign transition is invalid.");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const actor = await client.query(
        "SELECT 1 FROM user_roles WHERE user_id = $1 AND role IN ('operations', 'system_admin') LIMIT 1",
        [input.authenticatedOperationsId],
      );
      if (actor.rowCount !== 1) throw new Error("Forbidden: campaign administration requires operations permission.");
      const updated = await client.query(input.sql, input.parameters);
      if (updated.rowCount !== 1) throw new Error("Campaign transition is not valid for the current status.");
      await client.query(
        "INSERT INTO audit_events (actor_user_id, event_type, entity_type, entity_id, event_data, occurred_at) VALUES ($1, $2, 'campaign', $3, '{}'::jsonb, $4)",
        [input.authenticatedOperationsId, input.eventType, input.campaignId, input.now],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}
