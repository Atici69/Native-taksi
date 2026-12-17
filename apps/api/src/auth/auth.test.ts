import assert from "node:assert/strict";
import test from "node:test";
import { createOtpChallenge, verifyOtpChallenge } from "./otp.js";
import { hashSessionToken, issueSessionTokens } from "./session.js";

const now = new Date("2026-12-17T12:00:00.000Z");
const secret = "test-only-otp-hmac-secret-with-more-than-32-characters";

test("OTP verifies once and then becomes consumed", () => {
  const challenge = createOtpChallenge({
    id: "challenge-1",
    phoneE164: "+905551112233",
    code: "123456",
    secret,
    now,
  });
  const verified = verifyOtpChallenge(challenge, "123456", secret, now);
  assert.equal(verified.status, "verified");
  assert.equal(verifyOtpChallenge(verified.challenge, "123456", secret, now).status, "consumed");
});

test("OTP increments failed attempts and locks after configured limit", () => {
  let challenge = createOtpChallenge({
    id: "challenge-2",
    phoneE164: "+905551112233",
    code: "123456",
    secret,
    now,
    maxAttempts: 2,
  });
  const first = verifyOtpChallenge(challenge, "000000", secret, now);
  assert.equal(first.status, "invalid");
  challenge = first.challenge;
  const second = verifyOtpChallenge(challenge, "000000", secret, now);
  assert.equal(second.status, "locked");
  assert.equal(verifyOtpChallenge(second.challenge, "123456", secret, now).status, "locked");
});

test("expired OTP cannot be used", () => {
  const challenge = createOtpChallenge({
    id: "challenge-3",
    phoneE164: "+905551112233",
    code: "123456",
    secret,
    now,
    ttlSeconds: 60,
  });
  assert.equal(
    verifyOtpChallenge(challenge, "123456", secret, new Date(now.getTime() + 61_000)).status,
    "expired",
  );
});

test("session tokens are opaque, distinct and stored by hash", () => {
  const tokens = issueSessionTokens(now);
  assert.notEqual(tokens.accessToken, tokens.refreshToken);
  assert.equal(tokens.accessTokenHash, hashSessionToken(tokens.accessToken));
  assert.notEqual(tokens.accessToken, tokens.accessTokenHash);
  assert.ok(tokens.refreshExpiresAt > tokens.accessExpiresAt);
});
