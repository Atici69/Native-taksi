import { randomBytes } from "node:crypto";
import { Pool } from "pg";
import { AuthService } from "./auth/auth-service.js";
import { HttpSmsOtpProvider, UnavailableSmsOtpProvider } from "./auth/sms-otp-provider.js";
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
import { PostgresDriverOnboardingRepository } from "./identity/driver-onboarding.js";
import { PostgresDealerWalletRepository } from "./wallet/postgres-dealer-wallet-repository.js";
import { PostgresRideLifecycleRepository } from "./rides/postgres-ride-lifecycle-repository.js";
import { PostgresPassengerServiceFeeRepository } from "./fees/postgres-passenger-service-fee-repository.js";

const config = loadConfig();
const pool = config.DATABASE_URL
  ? new Pool({ connectionString: config.DATABASE_URL, max: 10, connectionTimeoutMillis: 5_000 })
  : undefined;

const authRepository = pool ? new PostgresAuthRepository(pool) : undefined;
if (config.SMS_OTP_ENDPOINT && (!config.SMS_OTP_API_KEY || !config.OTP_HMAC_SECRET)) {
  throw new Error("SMS_OTP_ENDPOINT requires SMS_OTP_API_KEY and OTP_HMAC_SECRET.");
}
const smsOtpProvider = config.SMS_OTP_ENDPOINT
  ? new HttpSmsOtpProvider(
      config.SMS_OTP_ENDPOINT,
      config.SMS_OTP_API_KEY!,
      config.SMS_OTP_SENDER,
    )
  : new UnavailableSmsOtpProvider();
const authRoutes = pool && authRepository
  ? {
      service: new AuthService(
        authRepository,
        smsOtpProvider,
        config.OTP_HMAC_SECRET ?? randomBytes(32).toString("hex"),
      ),
      repository: authRepository,
    }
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
      messaging: { repository: new PostgresRideMessagingRepository(pool) },
      driverOnboarding: new PostgresDriverOnboardingRepository(pool),
      dealerWallet: new PostgresDealerWalletRepository(pool),
      rideLifecycle: new PostgresRideLifecycleRepository(pool),
      passengerServiceFee: new PostgresPassengerServiceFeeRepository(pool),
    }
  : undefined;

const app = await buildApp({
  config,
  ...(pool ? { pool } : {}),
  ...(authRoutes ? { auth: authRoutes } : {}),
  ...(protectedRoutes ? { protectedRoutes } : {}),
});

const notificationRepository = protectedRoutes?.notifications;
let notificationCycleRunning = false;
const notificationTimer = notificationRepository
  ? setInterval(() => {
      if (notificationCycleRunning) return;
      notificationCycleRunning = true;
      void notificationRepository.deliverInAppNotifications(new Date())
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
  app.log.info({ signal }, "Shutting down TAG Taksi API");
  await app.close();
  await pool?.end();
  process.exit(0);
}

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));