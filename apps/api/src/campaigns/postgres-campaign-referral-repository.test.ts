import assert from "node:assert/strict";
import test from "node:test";
import type { Pool, PoolClient } from "pg";
import { PostgresCampaignReferralRepository } from "./postgres-campaign-referral-repository.js";

const now = new Date("2026-12-17T12:00:00.000Z");

function fakePool(options: {
  existingClaim?: boolean;
  existingCode?: string;
  invalidReferral?: boolean;
} = {}) {
  const statements: Array<{ sql: string; params: unknown[] | undefined }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      statements.push({ sql, params });
      if (sql.includes("FROM user_roles")) return { rows: [{}], rowCount: 1 };
      if (sql.includes("INSERT INTO campaigns")) return { rows: [{ id: "campaign-1" }], rowCount: 1 };
      if (sql.startsWith("UPDATE campaigns")) return { rows: [], rowCount: 1 };
      if (sql.includes("FROM campaigns WHERE id = $1 AND status = 'active'")) return { rows: [{}], rowCount: 1 };
      if (sql.includes("FROM campaign_claims WHERE campaign_id")) return options.existingClaim
        ? { rows: [{ id: "claim-existing" }], rowCount: 1 }
        : { rows: [], rowCount: 0 };
      if (sql.includes("INSERT INTO campaign_claims")) return { rows: [{ id: "claim-new" }], rowCount: 1 };
      if (sql.includes("UPDATE referral_attributions")) return { rows: [], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    },
    release: () => undefined,
  } as unknown as PoolClient;
  const pool = {
    connect: async () => client,
    query: async (sql: string, params?: unknown[]) => {
      statements.push({ sql, params });
      if (sql.includes("FROM user_referral_codes WHERE user_id")) return options.existingCode
        ? { rows: [{ code: options.existingCode }], rowCount: 1 }
        : { rows: [], rowCount: 0 };
      if (sql.includes("INSERT INTO user_referral_codes")) return { rows: [{ code: "A1B2C3D4E5F6" }], rowCount: 1 };
      if (sql.includes("INSERT INTO referral_attributions")) return options.invalidReferral
        ? { rows: [], rowCount: 0 }
        : { rows: [{ id: "referral-1" }], rowCount: 1 };
      if (sql.includes("FROM campaigns WHERE status = 'active'")) return { rows: [{
        id: "campaign-1", code: "WINTER26", title: "Winter campaign",
        description: "Campaign details", terms: "Terms apply", image_url: null,
        starts_at: now, ends_at: new Date(now.getTime() + 86_400_000),
      }], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    },
  } as unknown as Pool;
  return { pool, statements };
}

const draft = {
  code: "WINTER26",
  title: "Winter campaign",
  description: "Campaign details",
  terms: "Terms apply",
  audience: "all" as const,
  startsAt: now,
  endsAt: new Date(now.getTime() + 86_400_000),
};

test("operations can create approve and publish a campaign in separate steps", async () => {
  const { pool, statements } = fakePool();
  const repository = new PostgresCampaignReferralRepository(pool);
  const id = await repository.createDraft(draft, "operations-1");
  await repository.approveCampaign(id, "operations-1", now);
  await repository.publishCampaign(id, "operations-1", now);
  await repository.pauseCampaign(id, "operations-1", now);
  assert.equal(id, "campaign-1");
  assert.ok(statements.some((item) => item.sql.includes("status = 'approved'")));
  assert.ok(statements.some((item) => item.sql.includes("status = 'active'")));
  assert.ok(statements.some((item) => item.sql.includes("status = 'paused'")));
});

test("campaign list returns only active campaigns in the selected audience", async () => {
  const { pool, statements } = fakePool();
  const campaigns = await new PostgresCampaignReferralRepository(pool).listActiveCampaigns({
    authenticatedUserId: "driver-1",
    audienceRole: "driver",
    now,
  });
  assert.equal(campaigns[0]?.code, "WINTER26");
  assert.ok(statements.some((item) => item.sql.includes("audience IN ('all', $2)")));
});

test("campaign claims are idempotent for each user", async () => {
  const fresh = fakePool();
  const created = await new PostgresCampaignReferralRepository(fresh.pool).claimCampaign({
    campaignId: "campaign-1", authenticatedUserId: "driver-1", audienceRoles: ["driver"], now,
  });
  assert.deepEqual(created, { claimId: "claim-new", replayed: false });
  const existing = fakePool({ existingClaim: true });
  const replay = await new PostgresCampaignReferralRepository(existing.pool).claimCampaign({
    campaignId: "campaign-1", authenticatedUserId: "driver-1", audienceRoles: ["driver"], now,
  });
  assert.deepEqual(replay, { claimId: "claim-existing", replayed: true });
});

test("referral code is generated once and can be attributed by a different user", async () => {
  const { pool } = fakePool();
  const repository = new PostgresCampaignReferralRepository(pool);
  expectCode(await repository.getReferralCode("inviter-1"));
  assert.equal(await repository.attributeReferral({
    authenticatedInviteeId: "invitee-1",
    referralCode: "A1B2C3D4E5F6",
    now,
  }), "referral-1");
});

test("self referral and invalid campaign dates are rejected", async () => {
  const { pool } = fakePool({ invalidReferral: true });
  const repository = new PostgresCampaignReferralRepository(pool);
  await assert.rejects(repository.attributeReferral({
    authenticatedInviteeId: "invitee-1",
    referralCode: "A1B2C3D4E5F6",
    now,
  }), /invalid, self-referral/);
  await assert.rejects(repository.createDraft({
    ...draft,
    endsAt: now,
  }, "operations-1"), /Campaign draft is invalid/);
});

function expectCode(code: string): void {
  assert.match(code, /^[A-Z0-9]{6,20}$/);
}
