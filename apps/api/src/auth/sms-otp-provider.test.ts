import assert from "node:assert/strict";
import test from "node:test";
import { OtpDeliveryError } from "./auth-service.js";
import { HttpSmsOtpProvider, UnavailableSmsOtpProvider } from "./sms-otp-provider.js";

test("HTTP SMS relay sends OTP metadata over HTTPS with bearer authentication", async () => {
  let capturedUrl: string | null = null;
  let capturedInit: RequestInit | undefined;
  const provider = new HttpSmsOtpProvider(
    "https://sms-relay.example.test/v1/otp",
    "test-api-key-with-sufficient-length",
    "TAGTAKSI",
    async (url, init) => {
      capturedUrl = url.toString();
      capturedInit = init;
      return new Response(null, { status: 202 });
    },
  );

  await provider.sendOtp({
    recipientPhoneE164: "+905551112233",
    code: "123456",
    expiresInSeconds: 300,
    language: "tr",
  });

  assert.equal(capturedUrl, "https://sms-relay.example.test/v1/otp");
  assert.equal(capturedInit?.method, "POST");
  assert.equal(capturedInit?.redirect, "error");
  assert.equal((capturedInit?.headers as Record<string, string>).authorization, "Bearer test-api-key-with-sufficient-length");
  assert.deepEqual(JSON.parse(String(capturedInit?.body)), {
    recipientPhoneE164: "+905551112233",
    code: "123456",
    expiresInSeconds: 300,
    language: "tr",
    senderId: "TAGTAKSI",
  });
});

test("HTTP SMS relay hides provider failures behind a delivery error", async () => {
  const provider = new HttpSmsOtpProvider(
    "https://sms-relay.example.test/v1/otp",
    "test-api-key-with-sufficient-length",
    undefined,
    async () => new Response(null, { status: 503 }),
  );

  await assert.rejects(
    provider.sendOtp({
      recipientPhoneE164: "+905551112233",
      code: "123456",
      expiresInSeconds: 300,
      language: "en",
    }),
    OtpDeliveryError,
  );
});

test("SMS provider rejects insecure endpoints and short API keys", () => {
  assert.throws(
    () => new HttpSmsOtpProvider("http://sms-relay.example.test/otp", "test-api-key-with-sufficient-length"),
    /HTTPS/,
  );
  assert.throws(
    () => new HttpSmsOtpProvider("https://sms-relay.example.test/otp", "short"),
    /API key/,
  );
  assert.throws(
    () => new HttpSmsOtpProvider("https://user:pass@sms-relay.example.test/otp", "test-api-key-with-sufficient-length"),
    /credentials/,
  );
});

test("unconfigured SMS provider fails closed", async () => {
  await assert.rejects(
    new UnavailableSmsOtpProvider().sendOtp({
      recipientPhoneE164: "+905551112233",
      code: "123456",
      expiresInSeconds: 300,
      language: "ar",
    }),
    OtpDeliveryError,
  );
});
