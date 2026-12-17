import assert from "node:assert/strict";
import test from "node:test";
import { generateKeyPairSync } from "node:crypto";
import { FcmPushProvider } from "./fcm-push-provider.js";

function serviceAccount(): string {
  const pair = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  });
  return JSON.stringify({
    type: "service_account",
    project_id: "tag-taksi-test",
    client_email: "firebase-adminsdk@test.iam.gserviceaccount.com",
    private_key: pair.privateKey,
    token_uri: "https://oauth2.googleapis.com/token",
  });
}

test("FCM provider exchanges a signed service-account assertion and sends localized data", async () => {
  const requests: Array<{ url: string; init: RequestInit | undefined }> = [];
  const provider = new FcmPushProvider(serviceAccount(), {
    now: () => 1_800_000_000_000,
    fetcher: async (input, init) => {
      const url = String(input);
      requests.push({ url, init });
      if (url.includes("oauth2.googleapis.com")) {
        return new Response(JSON.stringify({ access_token: "access-token", expires_in: 3600 }), {
          status: 200,
        });
      }
      return new Response(JSON.stringify({ name: "projects/tag-taksi-test/messages/message-1" }), {
        status: 200,
      });
    },
  });
  const result = await provider.send({
    token: "device-token",
    notificationId: "notification-1",
    idempotencyKey: "ride-accepted-1",
    templateKey: "ride.accepted",
    language: "tr",
    variables: { rideId: "ride-1" },
  });
  assert.equal(result.providerId, "firebase-cloud-messaging");
  assert.equal(requests.length, 2);
  assert.ok(String(requests[0]?.init?.body).includes("jwt-bearer"));
  const sent = JSON.parse(String(requests[1]?.init?.body));
  assert.equal(sent.message.token, "device-token");
  assert.equal(sent.message.notification.body, "Yeni bir bildiriminiz var");
  assert.equal(sent.message.data.notificationId, "notification-1");
});

test("FCM provider rejects malformed or unsafe service-account configuration", () => {
  assert.throws(() => new FcmPushProvider("not-json"));
  assert.throws(() => new FcmPushProvider(JSON.stringify({
    project_id: "project",
    client_email: "service@example.com",
    private_key: "-----BEGIN PRIVATE KEY-----x",
    token_uri: "http://oauth2.googleapis.com/token",
  })));
});

test("FCM provider rejects invalid push command before sending", async () => {
  const provider = new FcmPushProvider(serviceAccount(), {
    fetcher: async () => { throw new Error("Network must not be called."); },
  });
  await assert.rejects(provider.send({
    token: " ",
    notificationId: "notification-1",
    idempotencyKey: "key",
    templateKey: "ride.accepted",
    language: "en",
    variables: {},
  }), /invalid/);
});
