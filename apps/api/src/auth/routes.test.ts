import assert from "node:assert/strict";
import test from "node:test";
import type { Pool } from "pg";
import { buildApp } from "../app.js";
import type { AppConfig } from "../config.js";

const config: AppConfig = {
  NODE_ENV: "test",
  HOST: "127.0.0.1",
  PORT: 8080,
};

test("OTP request fails closed until database, secret and SMS provider are configured", async () => {
  const app = await buildApp({ config });
  try {
    const response = await app.inject({
      method: "POST",
      url: "/v1/auth/otp/request",
      payload: { phoneE164: "+905551112233" },
    });
    assert.equal(response.statusCode, 503);
    assert.deepEqual(response.json(), { error: "otp_delivery_not_configured" });
  } finally {
    await app.close();
  }
});

test("authenticated profile endpoint fails closed without a database", async () => {
  const app = await buildApp({ config });
  try {
    const response = await app.inject({ method: "GET", url: "/v1/me" });
    assert.equal(response.statusCode, 503);
    assert.deepEqual(response.json(), { error: "auth_not_configured" });
  } finally {
    await app.close();
  }
});

test("OTP request validates phone input before database access", async () => {
  const app = await buildApp({
    config: {
      ...config,
      OTP_HMAC_SECRET: "test-otp-secret-with-more-than-thirty-two-characters",
    },
    pool: {} as Pool,
    otpDelivery: { sendCode: async () => undefined },
  });
  try {
    const response = await app.inject({
      method: "POST",
      url: "/v1/auth/otp/request",
      payload: { phoneE164: "05551112233" },
    });
    assert.equal(response.statusCode, 400);
  } finally {
    await app.close();
  }
});
