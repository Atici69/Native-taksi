import assert from "node:assert/strict";
import test from "node:test";
import { deliverNotification, retryDelaySeconds, validateNotification } from "./outbox.js";

const command = {
  idempotencyKey: "ride-accepted-ride-1",
  recipientUserId: "user-1",
  channel: "push" as const,
  templateKey: "ride.accepted",
  language: "tr" as const,
  variables: { driverName: "Test Driver", rideNumber: 42 },
};

test("valid notification command is accepted and provider identity returned", async () => {
  validateNotification(command);
  const result = await deliverNotification(command, {
    send: async () => ({ providerId: "push-provider", providerMessageId: "msg-1" }),
  });
  assert.equal(result.providerId, "push-provider");
});

test("invalid identity, template and variable payloads are rejected", () => {
  assert.throws(() => validateNotification({ ...command, idempotencyKey: " " }), /identity/);
  assert.throws(() => validateNotification({ ...command, templateKey: "INVALID TEMPLATE" }), /identity/);
  assert.throws(() => validateNotification({
    ...command, variables: { invalid_key: "x".repeat(501) },
  }), /variables/);
});

test("retry delay grows exponentially and is capped", () => {
  assert.equal(retryDelaySeconds(1), 15);
  assert.equal(retryDelaySeconds(2), 30);
  assert.equal(retryDelaySeconds(20), 3840 > 3600 ? 3600 : 3840);
  assert.throws(() => retryDelaySeconds(0), RangeError);
});

test("provider response without provider identity is rejected", async () => {
  await assert.rejects(
    deliverNotification(command, { send: async () => ({ providerId: " " }) }),
    /no provider identity/,
  );
});
