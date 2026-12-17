import { Pool } from "pg";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { PostgresAuthRepository } from "./auth/postgres-auth-repository.js";
import { PostgresDriverLocationRepository } from "./location/postgres-location-repository.js";
import { PostgresRideDispatchRepository } from "./dispatch/postgres-ride-acceptance.js";
import { PostgresRideRequestRepository } from "./rides/postgres-ride-request-repository.js";
import { PostgresDriverReviewRepository } from "./admin/postgres-driver-review-repository.js";
import { PostgresWalletTopUpRepository } from "./wallet/postgres-top-up-repository.js";
import { PostgresWalletAccountProvisioningRepository } from "./wallet/postgres-account-provisioning.js";
import { PostgresNotificationRepository } from "./notifications/postgres-notification-repository.js";
import { PostgresTariffRepository } from "./tariff/postgres-tariff-repository.js";
import { PostgresRideMessagingRepository } from "./messaging/postgres-ride-messaging-repository.js";
import { HttpTranslationProvider } from "./messaging/http-translation-provider.js";
import { FcmPushProvider } from "./notifications/fcm-push-provider.js";
import { PostgresDriverOnboardingRepository } from "./identity/driver-onboarding.js";
import { PostgresDealerWalletRepository } from "./wallet/postgres-dealer-wallet-repository.js";
import { PostgresRideLifecycleRepository } from "./rides/postgres-ride-lifecycle-repository.js";

const config = loadConfig();
const pool = config.DATABASE_URL
  ? new Pool({ connectionString: config.DATABASE_URL, max: 10, connectionTimeoutMillis: 5_000 })
  : undefined;

const authRepository = pool ? new PostgresAuthRepository(pool) : undefined;
const translationProvider = config.TRANSLATION_API_URL && config.TRANSLATION_API_TOKEN
  ? new HttpTranslationProvider({
      endpoint: config.TRANSLATION_API_URL,
      apiToken: config.TRANSLATION_API_TOKEN,
    })
  : undefined;
const pushProvider = config.FCM_SERVICE_ACCOUNT_JSON
  ? new FcmPushProvider(config.FCM_SERVICE_ACCOUNT_JSON)
  : undefined;
const protectedRoutes = pool && authRepository
  ? {
      auth: authRepository,
      locations: new PostgresDriverLocationRepository(pool),
      rideDispatch: new PostgresRideDispatchRepository(pool),
      rideRequests: new PostgresRideRequestRepository(pool),
      driverReviews: new PostgresDriverReviewRepository(pool),
      walletTopUps: new PostgresWalletTopUpRepository(pool),
      walletProvisioning: new PostgresWalletAccountProvisioningRepository(pool),
      notifications: new PostgresNotificationRepository(pool),
      tariffs: new PostgresTariffRepository(pool),
      messaging: {
        repository: new PostgresRideMessagingRepository(pool),
        ...(translationProvider ? { translator: translationProvider } : {}),
      },
      driverOnboarding: new PostgresDriverOnboardingRepository(pool),
      dealerWallet: new PostgresDealerWalletRepository(pool),
      rideLifecycle: new PostgresRideLifecycleRepository(pool),
    }
  : undefined;

const app = await buildApp({
  config,
  ...(pool ? { pool } : {}),
  ...(protectedRoutes ? { protectedRoutes } : {}),
});

const messagingRepository = protectedRoutes?.messaging?.repository;
let translationCycleRunning = false;
const translationTimer = translationProvider && messagingRepository
  ? setInterval(() => {
      if (translationCycleRunning) return;
      translationCycleRunning = true;
      void messagingRepository.deliverPendingTranslations(new Date(), translationProvider)
        .catch((error: unknown) => app.log.error({ error }, "TAG Taksi translation cycle failed"))
        .finally(() => { translationCycleRunning = false; });
    }, 3_000)
  : undefined;

const notificationRepository = protectedRoutes?.notifications;
let notificationCycleRunning = false;
const notificationTimer = notificationRepository
  ? setInterval(() => {
      if (notificationCycleRunning) return;
      notificationCycleRunning = true;
      const now = new Date();
      const deliveries: Promise<unknown>[] = [
        notificationRepository.deliverInAppNotifications(now),
      ];
      if (pushProvider) deliveries.push(notificationRepository.deliverPushNotifications(now, pushProvider));
      void Promise.all(deliveries)
        .catch((error: unknown) => app.log.error({ error }, "TAG Taksi notification cycle failed"))
        .finally(() => { notificationCycleRunning = false; });
    }, 2_000)
  : undefined;

const dispatchRepository = protectedRoutes?.rideDispatch;
let dispatchCycleRunning = false;
const dispatchTimer = dispatchRepository
  ? setInterval(() => {
      if (dispatchCycleRunning) return;
      dispatchCycleRunning = true;
      void dispatchRepository.dispatchPendingRides(new Date())
        .catch((error: unknown) => app.log.error({ error }, "TAG Taksi dispatch cycle failed"))
        .finally(() => { dispatchCycleRunning = false; });
    }, 5_000)
  : undefined;

try {
  await app.listen({ host: config.HOST, port: config.PORT });
} catch (error) {
  app.log.error(error);
  await pool?.end();
  process.exit(1);
}

async function shutdown(signal: string): Promise<void> {
  if (dispatchTimer) clearInterval(dispatchTimer);
  if (notificationTimer) clearInterval(notificationTimer);
  if (translationTimer) clearInterval(translationTimer);
  app.log.info({ signal }, "Shutting down TAG Taksi API");
  await app.close();
  await pool?.end();
  process.exit(0);
}

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));
