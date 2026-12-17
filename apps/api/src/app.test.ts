import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "./app.js";
import { OtpDeliveryError, type AuthService } from "./auth/auth-service.js";
import type { PostgresAuthRepository } from "./auth/postgres-auth-repository.js";
import type { AppConfig } from "./config.js";

const config: AppConfig = {
  NODE_ENV: "test",
  HOST: "127.0.0.1",
  PORT: 8080,
};

test("liveness endpoint reports service status without database", async () => {
  const app = await buildApp({ config });
  try {
    const response = await app.inject({ method: "GET", url: "/health/live" });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), { status: "ok", service: "tag-taksi-api" });
  } finally {
    await app.close();
  }
});

test("readiness fails closed when database pool is not configured", async () => {
  const app = await buildApp({ config });
  try {
    const response = await app.inject({ method: "GET", url: "/health/ready" });
    assert.equal(response.statusCode, 503);
    assert.deepEqual(response.json(), { status: "not_ready", dependency: "database" });
  } finally {
    await app.close();
  }
});
test("OTP routes are registered and fail closed when SMS delivery is unavailable", async () => {
  const service = {
    requestOtp: async () => { throw new OtpDeliveryError(); },
  } as unknown as AuthService;
  const app = await buildApp({
    config,
    auth: {
      service,
      repository: {} as PostgresAuthRepository,
    },
  });
  try {
    const response = await app.inject({
      method: "POST",
      url: "/v1/auth/otp/request",
      payload: { phoneE164: "+905551112233", language: "tr" },
    });
    assert.equal(response.statusCode, 503);
    assert.deepEqual(response.json(), { error: "otp_delivery_unavailable" });
  } finally {
    await app.close();
  }
});
