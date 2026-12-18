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
import type { PostgresPassengerWalletRepository } from "../wallet/postgres-passenger-wallet-repository.js";
import { buildApp } from "../app.js";
import type { ProtectedRouteDependencies } from "./protected-routes.js";

const token = "a".repeat(40);

async function createApp(role: "passenger" | "driver" | "dealer" | "operations") {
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
    notifications: {
      getInbox: async () => [],
      markRead: async () => true,
    } as unknown as PostgresNotificationRepository,
    walletProvisioning: {
      ensureOwnWalletAccounts: async (userId: string) => {
        calls.push({ method: "wallet-provision", input: userId });
        return [{ accountId: "wallet-1", accountKind: role === "passenger" ? "passenger_available" : "driver_available", currency: "TRY" }];
      },
    } as unknown as PostgresWalletAccountProvisioningRepository,
    passengerWallet: {
      getBalance: async (userId: string) => {
        calls.push({ method: "passenger-wallet-balance", input: userId });
        return 12345;
      },
      getLedgerHistory: async (userId: string, limit: number) => {
        calls.push({ method: "passenger-wallet-ledger", input: { userId, limit } });
        return [];
      },
    } as unknown as PostgresPassengerWalletRepository,
  };
  const app = await buildApp({
    config: { NODE_ENV: "test", HOST: "127.0.0.1", PORT: 8080 },
    protectedRoutes,
  });
  return { app, calls };
}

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

test("passenger can read only their own TAG Wallet balance and history", async () => {
  const { app, calls } = await createApp("passenger");
  const balance = await app.inject({
    method: "GET",
    url: "/v1/passenger/wallet",
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(balance.statusCode, 200);
  assert.deepEqual(balance.json(), { balanceMinor: 12345, currency: "TRY" });
  assert.ok(calls.some((call) => call.method === "wallet-provision" && call.input === "passenger-user-1"));
  assert.ok(calls.some((call) => call.method === "passenger-wallet-balance" && call.input === "passenger-user-1"));

  const ledger = await app.inject({
    method: "GET",
    url: "/v1/passenger/wallet/ledger?limit=5",
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(ledger.statusCode, 200);
  assert.deepEqual(ledger.json(), { entries: [] });
  assert.ok(calls.some((call) => call.method === "passenger-wallet-ledger" &&
    (call.input as { userId: string; limit: number }).userId === "passenger-user-1" &&
    (call.input as { userId: string; limit: number }).limit === 5));
  await app.close();
});

test("driver cannot access passenger TAG Wallet endpoints", async () => {
  const { app } = await createApp("driver");
  const response = await app.inject({
    method: "GET",
    url: "/v1/passenger/wallet",
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(response.statusCode, 403);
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
});
