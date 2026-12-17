import assert from "node:assert/strict";
import test from "node:test";
import { loadConfig } from "./config.js";

test("development can run without OTP delivery configuration", () => {
  const config = loadConfig({ NODE_ENV: "development" });
  assert.equal(config.OTP_HMAC_SECRET, undefined);
  assert.equal(config.SMS_GATEWAY_URL, undefined);
});

test("OTP settings must be supplied as a complete set", () => {
  assert.throws(() => loadConfig({
    NODE_ENV: "development",
    OTP_HMAC_SECRET: "a".repeat(40),
  }));
});

test("production requires the OTP HMAC secret and SMS gateway", () => {
  assert.throws(() => loadConfig({ NODE_ENV: "production" }));
});

test("SMS gateway configuration requires HTTPS", () => {
  assert.throws(() => loadConfig({
    NODE_ENV: "development",
    OTP_HMAC_SECRET: "a".repeat(40),
    SMS_GATEWAY_URL: "http://gateway.example/send",
    SMS_GATEWAY_TOKEN: "b".repeat(24),
  }));
});

test("complete HTTPS OTP configuration is accepted", () => {
  const config = loadConfig({
    NODE_ENV: "production",
    OTP_HMAC_SECRET: "a".repeat(40),
    SMS_GATEWAY_URL: "https://gateway.example/send",
    SMS_GATEWAY_TOKEN: "b".repeat(24),
  });
  assert.equal(config.SMS_GATEWAY_URL, "https://gateway.example/send");
});
