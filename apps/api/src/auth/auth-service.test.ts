import assert from "node:assert/strict";
import test from "node:test";
import { AuthService, OtpDeliveryError, type SmsOtpProvider } from "./auth-service.js";
import type { PostgresAuthRepository } from "./postgres-auth-repository.js";

const now = new Date("2026-12-17T12:00:00.000Z");
const secret = "test-only-otp-hmac-secret-with-more-than-32-characters";

function setup(providerFails = false) {
  const calls: Array<{ kind: string; value?: unknown }> = [];
  const repository = {
    createOtpChallenge: async (input: { code: string }) => {
      calls.push({ kind: "create", value: input.code });
      return { challengeId: "challenge-1", expiresAt: new Date(now.getTime() + 300_000) };
    },
    invalidateOtpChallenge: async (id: string) => calls.push({ kind: "invalidate", value: id }),
  } as unknown as PostgresAuthRepository;
  const provider: SmsOtpProvider = {
    sendOtp: async (input) => {
      calls.push({ kind: "send", value: input });
      if (providerFails) throw new Error("provider private error");
    },
  };
  return { service: new AuthService(repository, provider, secret), calls };
}

test("OTP service sends code through provider but returns only challenge metadata", async () => {
  const { service, calls } = setup();
  const result = await service.requestOtp({
    phoneE164: "+905551112233", ipAddress: "203.0.113.10", now, language: "tr",
  });
  assert.equal(result.challengeId, "challenge-1");
  const sent = calls.find((call) => call.kind === "send")?.value as { code: string };
  assert.match(sent.code, /^\d{6}$/);
  assert.equal("code" in result, false);
});

test("failed SMS delivery invalidates challenge and hides provider internals", async () => {
  const { service, calls } = setup(true);
  await assert.rejects(
    service.requestOtp({ phoneE164: "+905551112233", ipAddress: "203.0.113.10", now }),
    OtpDeliveryError,
  );
  assert.ok(calls.some((call) => call.kind === "invalidate" && call.value === "challenge-1"));
});
