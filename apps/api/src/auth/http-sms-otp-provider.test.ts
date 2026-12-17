import assert from "node:assert/strict";
import test from "node:test";
import { HttpSmsOtpProvider } from "./http-sms-otp-provider.js";

test("sends the configured message request over HTTPS", async () => {
  let captured: RequestInit | undefined;
  const provider = new HttpSmsOtpProvider(
    "https://gateway.example/send",
    "test-bearer-value-123456",
    async (_input, init) => {
      captured = init;
      return new Response(null, { status: 202 });
    },
  );
  await provider.sendOtp({
    recipientPhoneE164: "+905551112233",
    code: "123456",
    expiresInSeconds: 300,
    language: "tr",
  });
  assert.equal(captured?.method, "POST");
  assert.equal((captured?.headers as Record<string, string>).authorization, "Bearer test-bearer-value-123456");
  assert.deepEqual(JSON.parse(String(captured?.body)), {
    recipientPhoneE164: "+905551112233",
    code: "123456",
    expiresInSeconds: 300,
    language: "tr",
  });
});

test("rejects insecure gateway addresses and short credentials", () => {
  assert.throws(() => new HttpSmsOtpProvider("http://gateway.example/send", "test-bearer-value-123456"));
  assert.throws(() => new HttpSmsOtpProvider("https://gateway.example/send", "short"));
});

test("rejects unsuccessful gateway responses", async () => {
  const provider = new HttpSmsOtpProvider(
    "https://gateway.example/send",
    "test-bearer-value-123456",
    async () => new Response(null, { status: 503 }),
  );
  await assert.rejects(provider.sendOtp({
    recipientPhoneE164: "+905551112233",
    code: "123456",
    expiresInSeconds: 300,
    language: "en",
  }));
});
