import assert from "node:assert/strict";
import test from "node:test";
import type { PostgresAuthRepository } from "../auth/postgres-auth-repository.js";
import type { PostgresDriverLocationRepository } from "../location/postgres-location-repository.js";
import type { PostgresRideDispatchRepository } from "../dispatch/postgres-ride-acceptance.js";
import type { PostgresRideRequestRepository } from "../rides/postgres-ride-request-repository.js";
import type { PostgresDriverReviewRepository } from "../admin/postgres-driver-review-repository.js";
import type { WalletTopUpRepository } from "../wallet/top-up.js";
import type { PostgresWalletAccountProvisioningRepository } from "../wallet/postgres-account-provisioning.js";
import type { PostgresNotificationRepository } from "../notifications/postgres-notification-repository.js";
import type { PostgresTariffRepository } from "../tariff/postgres-tariff-repository.js";
import type { PostgresRideMessagingRepository } from "../messaging/postgres-ride-messaging-repository.js";
import type { PostgresDriverOnboardingRepository } from "../identity/driver-onboarding.js";
import type { PostgresDealerWalletRepository } from "../wallet/postgres-dealer-wallet-repository.js";
import type { PostgresRideLifecycleRepository } from "../rides/postgres-ride-lifecycle-repository.js";
import type { PostgresPassengerServiceFeeRepository } from "../fees/postgres-passenger-service-fee-repository.js";
import type { PostgresDriverServiceFeeRepository } from "../fees/postgres-driver-service-fee-repository.js";
import { buildApp } from "../app.js";
import type { ProtectedRouteDependencies } from "./protected-routes.js";

const token = "a".repeat(40);

async function createApp(role: "passenger" | "driver" | "dealer" | "operations" | "system_admin", withMeterEvidence = true) {
  const calls: Array<{ method: string; input?: unknown }> = [];
  const auth = {
    authenticateAccessToken: async () => ({
      userId: `${role}-user-1`,
      phoneE164: "+905551112233",
      preferredLanguage: "tr" as const,
      roles: [role],
    }),
    revokeSession: async () => undefined,
  } as unknown as PostgresAuthRepository;
  const protectedRoutes: ProtectedRouteDependencies = {
    auth,
    ...(withMeterEvidence ? { meterEvidence: { repository: {} as never, verifier: {} as never } } : {}),
    locations: {
      setLocationConsent: async (...args: unknown[]) => calls.push({ method: "consent", input: args }),
      setOnline: async (...args: unknown[]) => calls.push({ method: "online", input: args }),
      setOffline: async (...args: unknown[]) => calls.push({ method: "offline", input: args }),
      updateLocation: async (...args: unknown[]) => calls.push({ method: "location", input: args }),
    } as unknown as PostgresDriverLocationRepository,
    rideDispatch: {
      createOffersForRide: async () => 2,
      acceptRide: async (input: unknown) => {
        calls.push({ method: "accept", input });
        return { rideId: "ride-1", driverId: `${role}-user-1`, vehicleId: "vehicle-1", status: "accepted", acceptedAt: new Date(), replayed: false };
      },
    } as unknown as PostgresRideDispatchRepository,
    rideRequests: {
      createRideRequest: async (input: unknown) => {
        calls.push({ method: "request", input });
        return { rideId: "ride-1", status: "requested", requestedAt: new Date(), dispatchExpiresAt: new Date(), replayed: false };
      },
    } as unknown as PostgresRideRequestRepository,
    driverReviews: {} as PostgresDriverReviewRepository,
    walletTopUps: {} as WalletTopUpRepository,
    passengerServiceFee: {
      getSettings: async () => ({
        enabled: false,
        amountMinor: 2000,
        vatRateBps: 0,
        version: 1,
        updatedBy: null,
        updatedAt: new Date(),
        changeReason: "initial_configuration",
      }),
      updateSettings: async (input: {
        actorUserId: string;
        enabled: boolean;
        amountMinor: number;
        vatRateBps: number;
        reason: string;
        now: Date;
      }) => {
        if (input.enabled && input.vatRateBps <= 0) throw new TypeError("VAT rate must be configured");
        return {
          enabled: input.enabled,
          amountMinor: input.amountMinor,
          vatRateBps: input.vatRateBps,
          version: 2,
          updatedBy: input.actorUserId,
          updatedAt: input.now,
          changeReason: input.reason,
        };
      },
    } as unknown as PostgresPassengerServiceFeeRepository,
    driverServiceFee: {
      getSettings: async () => ({
        enabled: false,
        rateBps: 1000,
        vatRateBps: 0,
        version: 1,
        updatedBy: null,
        updatedAt: new Date(),
        changeReason: "initial_configuration",
      }),
      updateSettings: async (input: {
        actorUserId: string;
        enabled: boolean;
        rateBps: number;
        vatRateBps: number;
        reason: string;
        now: Date;
      }) => {
        if (input.enabled && (input.rateBps <= 0 || input.vatRateBps <= 0)) throw new TypeError("Rate and VAT required");
        return {
          enabled: input.enabled,
          rateBps: input.rateBps,
          vatRateBps: input.vatRateBps,
          version: 2,
        };
      },
    } as unknown as PostgresDriverServiceFeeRepository,
    rideLifecycle: {
      listRides: async () => [],
      getRide: async () => ({ rideId: "ride-1", status: "accepted" }),
      markDriverArrived: async () => ({ rideId: "ride-1", status: "driver_arrived", replayed: false }),
      startRide: async () => ({ rideId: "ride-1", status: "in_progress", replayed: false }),
      cancelRide: async () => ({ rideId: "ride-1", status: "cancelled", replayed: false }),
    } as unknown as PostgresRideLifecycleRepository,
    dealerWallet: {
      assignDriver: async () => ({ assignmentId: "assignment-1", replayed: false }),
      revokeAssignment: async () => undefined,
      listAssignedDrivers: async () => [],
      getWalletBalance: async () => 12345,
      getLedgerHistory: async () => [],
      canDealerAccessDriver: async () => true,
    } as unknown as PostgresDealerWalletRepository,
    driverOnboarding: {
      createOrGetApplication: async () => ({ applicationId: "application-1", status: "draft" }),
      submitApplication: async () => undefined,
      createVehicle: async () => "vehicle-1",
      activateOwnVehicle: async () => undefined,
      createDocumentUploadIntent: async () => ({ objectKey: "key", uploadUrl: "https://storage.example/upload", expiresAt: new Date() }),
      finalizeDocumentUpload: async () => "document-1",
    } as unknown as PostgresDriverOnboardingRepository,
    messaging: {
      repository: {
        getMessages: async () => [],
        sendMessage: async () => ({ id: "message-1", rideId: "ride-1", senderUserId: "passenger-user-1", recipientUserId: "driver-1", originalBody: "Hello", displayedBody: "Hello", sourceLanguage: "en", targetLanguage: "en", translationStatus: "ready", createdAt: new Date() }),
      } as unknown as PostgresRideMessagingRepository,
    },
    tariffs: {} as PostgresTariffRepository,
    notifications: {
      getInbox: async () => [],
      markRead: async () => true,
    } as unknown as PostgresNotificationRepository,
    walletProvisioning: {
      ensureOwnWalletAccounts: async (userId: string) => [{ accountId: "wallet-1", accountKind: "driver_available", currency: "TRY" }],
    } as unknown as PostgresWalletAccountProvisioningRepository,
  };
  const app = await buildApp({
    config: { NODE_ENV: "test", HOST: "127.0.0.1", PORT: 8080 },
    protectedRoutes,
  });
  return { app, calls };
}

test("system admin can read driver service fee settings", async () => {
  const { app } = await createApp("system_admin");
  const response = await app.inject({
    method: "GET",
    url: "/v1/admin/driver-service-fee",
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().enabled, false);
  assert.equal(response.json().rateBps, 1000);
  await app.close();
});

test("system admin can enable 10 percent driver service fee after configuring VAT", async () => {
  const { app } = await createApp("system_admin");
  const response = await app.inject({
    method: "PATCH",
    url: "/v1/admin/driver-service-fee",
    headers: { authorization: `Bearer ${token}` },
    payload: { enabled: true, rateBps: 1000, vatRateBps: 2000, reason: "approved driver fee" },
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().enabled, true);
  assert.equal(response.json().rateBps, 1000);
  await app.close();
});

test("system admin cannot enable driver service fee before verified meter provider is configured", async () => {
  const { app } = await createApp("system_admin", false);
  const response = await app.inject({
    method: "PATCH",
    url: "/v1/admin/driver-service-fee",
    headers: { authorization: `Bearer ${token}` },
    payload: { enabled: true, rateBps: 1000, vatRateBps: 2000, reason: "provider missing" },
  });
  assert.equal(response.statusCode, 409);
  assert.equal(response.json().error, "verified_meter_provider_required");
  await app.close();
});

test("passenger cannot change driver service fee settings", async () => {
  const { app } = await createApp("passenger");
  const response = await app.inject({
    method: "PATCH",
    url: "/v1/admin/driver-service-fee",
    headers: { authorization: `Bearer ${token}` },
    payload: { enabled: true, rateBps: 1000, vatRateBps: 2000, reason: "unauthorized" },
  });
  assert.equal(response.statusCode, 403);
  await app.close();
});

test("system admin can read passenger service fee settings and preview", async () => {
  const { app } = await createApp("system_admin");
  const response = await app.inject({
    method: "GET",
    url: "/v1/admin/passenger-service-fee",
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().settings.enabled, false);
  assert.equal(response.json().preview.totalMinor, 0);
  await app.close();
});

test("passenger cannot read passenger service fee admin settings", async () => {
  const { app } = await createApp("passenger");
  const response = await app.inject({
    method: "GET",
    url: "/v1/admin/passenger-service-fee",
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(response.statusCode, 403);
  await app.close();
});

test("system admin can enable passenger fee after configuring VAT", async () => {
  const { app } = await createApp("system_admin");
  const response = await app.inject({
    method: "PATCH",
    url: "/v1/admin/passenger-service-fee",
    headers: { authorization: `Bearer ${token}` },
    payload: {
      enabled: true,
      amountMinor: 2000,
      vatRateBps: 2000,
      reason: "approved configuration",
    },
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().settings.enabled, true);
  assert.equal(response.json().preview.totalMinor, 2400);
  await app.close();
});

test("system admin cannot enable passenger fee without VAT rate", async () => {
  const { app } = await createApp("system_admin");
  const response = await app.inject({
    method: "PATCH",
    url: "/v1/admin/passenger-service-fee",
    headers: { authorization: `Bearer ${token}` },
    payload: {
      enabled: true,
      amountMinor: 2000,
      vatRateBps: 0,
      reason: "missing VAT",
    },
  });
  assert.equal(response.statusCode, 400);
  await app.close();
});

test("protected ride endpoint rejects missing bearer token", async () => {
  const { app } = await createApp("passenger");
  const response = await app.inject({
    method: "POST",
    url: "/v1/rides",
    headers: { "idempotency-key": "request-1" },
    payload: { pickup: { latitude: 41, longitude: 29 } },
  });
  assert.equal(response.statusCode, 401);
  await app.close();
});

test("passenger can request a ride and server supplies passenger identity", async () => {
  const { app, calls } = await createApp("passenger");
  const response = await app.inject({
    method: "POST",
    url: "/v1/rides",
    headers: { authorization: `Bearer ${token}`, "idempotency-key": "request-1" },
    payload: { pickup: { latitude: 41, longitude: 29 } },
  });
  assert.equal(response.statusCode, 201);
  const call = calls.find((item) => item.method === "request");
  assert.equal((call?.input as { authenticatedPassengerId: string }).authenticatedPassengerId, "passenger-user-1");
  await app.close();
});

test("driver cannot create passenger ride request but can accept a ride", async () => {
  const { app, calls } = await createApp("driver");
  const denied = await app.inject({
    method: "POST",
    url: "/v1/rides",
    headers: { authorization: `Bearer ${token}`, "idempotency-key": "request-1" },
    payload: { pickup: { latitude: 41, longitude: 29 } },
  });
  assert.equal(denied.statusCode, 403);
  const accepted = await app.inject({
    method: "POST",
    url: "/v1/rides/11111111-1111-4111-8111-111111111111/accept",
    headers: { authorization: `Bearer ${token}`, "idempotency-key": "accept-1" },
  });
  assert.equal(accepted.statusCode, 200);
  const call = calls.find((item) => item.method === "accept");
  assert.equal((call?.input as { authenticatedDriverId: string }).authenticatedDriverId, "driver-user-1");
  await app.close();
});

test("passenger cannot use dealer wallet top-up route", async () => {
  const { app } = await createApp("passenger");
  const response = await app.inject({
    method: "POST",
    url: "/v1/dealer/drivers/11111111-1111-4111-8111-111111111111/wallet/topups",
    headers: { authorization: `Bearer ${token}`, "idempotency-key": "topup-1" },
    payload: { amountMinor: 1000, externalReference: "cash-001" },
  });
  assert.equal(response.statusCode, 403);
  await app.close();
})
test("meter completion is fail-closed until an authorized provider verifier is configured", async () => {
  const { app } = await createApp("driver", false);
  const response = await app.inject({
    method: "POST",
    url: "/v1/rides/11111111-1111-4111-8111-111111111111/meter-completion",
    headers: { authorization: `Bearer ${token}` },
    payload: {
      deviceId: "meter-device-01",
      transactionReference: "transaction-01",
      amountMinor: 18450,
      currency: "TRY",
      capturedAt: "2026-12-17T12:00:00.000Z",
      signedPayload: "unverified-device-payload",
    },
  });
  assert.equal(response.statusCode, 503);
  await app.close();
});
test("ride participants can use authenticated chat endpoints", async () => {
  const { app } = await createApp("passenger");
  const sent = await app.inject({
    method: "POST",
    url: "/v1/rides/11111111-1111-4111-8111-111111111111/messages",
    headers: { authorization: `Bearer ${token}`, "idempotency-key": "message-001" },
    payload: { body: "Merhaba, geliyorum." },
  });
  assert.equal(sent.statusCode, 201);
  const history = await app.inject({
    method: "GET",
    url: "/v1/rides/11111111-1111-4111-8111-111111111111/messages",
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(history.statusCode, 200);
  await app.close();
});

test("passenger can open a driver application but private uploads stay disabled without storage provider", async () => {
  const { app } = await createApp("passenger");
  const application = await app.inject({
    method: "POST",
    url: "/v1/driver/applications",
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(application.statusCode, 200);
  const upload = await app.inject({
    method: "POST",
    url: "/v1/driver/documents/upload-intent",
    headers: { authorization: `Bearer ${token}` },
    payload: { documentType: "identity", contentType: "application/pdf", sizeBytes: 1024 },
  });
  assert.equal(upload.statusCode, 403);
  await app.close();
});

test("approved driver role can register vehicle through onboarding endpoint", async () => {
  const { app } = await createApp("driver");
  const response = await app.inject({
    method: "POST",
    url: "/v1/driver/vehicles",
    headers: { authorization: `Bearer ${token}` },
    payload: { plateNumber: "34 ABC 123", make: "Toyota", model: "Corolla", modelYear: 2022 },
  });
  assert.equal(response.statusCode, 201);
  await app.close();
});

test("dealer can read own wallet balance while passenger cannot", async () => {
  const dealer = await createApp("dealer");
  const allowed = await dealer.app.inject({
    method: "GET",
    url: "/v1/dealer/wallet",
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(allowed.statusCode, 200);
  assert.equal(allowed.json().balanceMinor, 12345);
  await dealer.app.close();

  const passenger = await createApp("passenger");
  const denied = await passenger.app.inject({
    method: "GET",
    url: "/v1/dealer/wallet",
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(denied.statusCode, 403);
  await passenger.app.close();
});

test("driver can move assigned ride through arrival and start endpoints", async () => {
  const { app } = await createApp("driver");
  const arrived = await app.inject({
    method: "POST",
    url: "/v1/rides/11111111-1111-4111-8111-111111111111/arrived",
    headers: { authorization: `Bearer ${token}`, "idempotency-key": "arrived-1" },
  });
  assert.equal(arrived.statusCode, 200);
  const started = await app.inject({
    method: "POST",
    url: "/v1/rides/11111111-1111-4111-8111-111111111111/start",
    headers: { authorization: `Bearer ${token}`, "idempotency-key": "start-1" },
  });
  assert.equal(started.statusCode, 200);
  await app.close();
});
