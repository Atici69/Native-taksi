import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { AuthorizationContext } from "../access/authorization.js";
import { PostgresAuthRepository } from "../auth/postgres-auth-repository.js";
import { PostgresDriverLocationRepository } from "../location/postgres-location-repository.js";
import { PostgresRideDispatchRepository } from "../dispatch/postgres-ride-acceptance.js";
import { PostgresRideRequestRepository } from "../rides/postgres-ride-request-repository.js";
import { PostgresDriverReviewRepository } from "../admin/postgres-driver-review-repository.js";
import { topUpDriverWallet, type WalletTopUpRepository } from "../wallet/top-up.js";
import { PostgresWalletAccountProvisioningRepository } from "../wallet/postgres-account-provisioning.js";
import { PostgresNotificationRepository } from "../notifications/postgres-notification-repository.js";
import { PostgresTariffRepository } from "../tariff/postgres-tariff-repository.js";
import { estimateFare } from "../tariff/estimate.js";
import { PostgresMeterEvidenceRepository } from "../rides/postgres-meter-evidence-repository.js";
import type { MeterEvidenceVerifier } from "../rides/lifecycle.js";
import { PostgresRideMessagingRepository } from "../messaging/postgres-ride-messaging-repository.js";
import type { TranslationProvider } from "../messaging/translation-provider.js";
import { PostgresDriverOnboardingRepository, type DriverDocumentType } from "../identity/driver-onboarding.js";
import type { PrivateDocumentStorageProvider } from "../identity/private-document-storage.js";
import { PostgresDealerWalletRepository } from "../wallet/postgres-dealer-wallet-repository.js";
import { PostgresRideLifecycleRepository } from "../rides/postgres-ride-lifecycle-repository.js";
import { PostgresCampaignReferralRepository } from "../campaigns/postgres-campaign-referral-repository.js";

export interface ProtectedRouteDependencies {
  auth: PostgresAuthRepository;
  locations: PostgresDriverLocationRepository;
  rideDispatch: PostgresRideDispatchRepository;
  rideRequests: PostgresRideRequestRepository;
  driverReviews: PostgresDriverReviewRepository;
  walletTopUps: WalletTopUpRepository;
  walletProvisioning: PostgresWalletAccountProvisioningRepository;
  notifications: PostgresNotificationRepository;
  tariffs: PostgresTariffRepository;
  meterEvidence?: { repository: PostgresMeterEvidenceRepository; verifier: MeterEvidenceVerifier };
  messaging?: { repository: PostgresRideMessagingRepository; translator?: TranslationProvider };
  driverOnboarding: PostgresDriverOnboardingRepository;
  documentStorage?: PrivateDocumentStorageProvider;
  dealerWallet: PostgresDealerWalletRepository;
  rideLifecycle: PostgresRideLifecycleRepository;
  campaigns: PostgresCampaignReferralRepository;
}

type AuthenticatedRequestUser = Awaited<ReturnType<PostgresAuthRepository["authenticateAccessToken"]>>;

const rideRequestSchema = z.object({
  pickup: z.object({
    latitude: z.number().finite().min(-90).max(90),
    longitude: z.number().finite().min(-180).max(180),
  }).strict(),
  destination: z.object({
    latitude: z.number().finite().min(-90).max(90),
    longitude: z.number().finite().min(-180).max(180),
  }).strict().optional(),
}).strict();

const locationSchema = z.object({
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  accuracyMeters: z.number().finite().min(0).max(100),
}).strict();

const presenceSchema = z.object({
  status: z.enum(["online", "offline"]),
  vehicleId: z.string().uuid().optional(),
}).strict();

const consentSchema = z.object({ granted: z.boolean() }).strict();

const topUpSchema = z.object({
  amountMinor: z.number().int().safe().positive(),
  externalReference: z.string().trim().min(1).max(160),
}).strict();

const campaignDraftSchema = z.object({
  code: z.string().trim().min(3).max(40),
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(2000),
  terms: z.string().max(5000).default(""),
  imageUrl: z.string().url().startsWith("https://").max(1000).optional(),
  audience: z.enum(["all", "passenger", "driver"]),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
}).strict();

const referralAttributionSchema = z.object({
  code: z.string().trim().min(6).max(20),
}).strict();

const referralReviewSchema = z.object({
  decision: z.enum(["qualified", "rejected"]),
}).strict();

const cancelRideSchema = z.object({ reason: z.string().trim().min(1).max(500) }).strict();

const vehicleRegistrationSchema = z.object({
  plateNumber: z.string().trim().min(5).max(16),
  make: z.string().trim().min(1).max(80),
  model: z.string().trim().min(1).max(80),
  modelYear: z.number().int().min(1980).max(2100).optional(),
}).strict();

const documentUploadIntentSchema = z.object({
  documentType: z.enum(["identity", "driving_license", "vehicle_registration", "commercial_taxi_authorization", "other"]),
  contentType: z.enum(["application/pdf", "image/jpeg", "image/png"]),
  sizeBytes: z.number().int().positive().max(10 * 1024 * 1024),
}).strict();

const documentFinalizeSchema = z.object({
  documentType: z.enum(["identity", "driving_license", "vehicle_registration", "commercial_taxi_authorization", "other"]),
  objectKey: z.string().trim().min(1).max(500),
}).strict();

const messageSchema = z.object({ body: z.string().trim().min(1).max(2000) }).strict();

const meterDeviceRegistrationSchema = z.object({
  vehicleId: z.string().uuid(),
  providerCode: z.string().regex(/^[a-z][a-z0-9_-]{1,39}$/),
  externalDeviceId: z.string().trim().min(1).max(128),
  verificationKeyReference: z.string().startsWith("secret-manager://").max(200),
}).strict();

const meterCompletionSchema = z.object({
  deviceId: z.string().trim().min(1).max(128),
  transactionReference: z.string().trim().min(1).max(128),
  amountMinor: z.number().int().safe().positive(),
  currency: z.literal("TRY"),
  capturedAt: z.string().datetime(),
  signedPayload: z.string().min(1).max(100_000),
}).strict();

const tariffDraftSchema = z.object({
  regionCode: z.string().trim().min(1).max(16),
  vehicleClass: z.string().trim().min(1).max(40),
  versionLabel: z.string().trim().min(1).max(80),
  sourceReference: z.string().url().startsWith("https://").max(500),
  effectiveFrom: z.string().datetime(),
  effectiveUntil: z.string().datetime().optional(),
  openingFareMinor: z.number().int().safe().nonnegative(),
  perKilometerMinor: z.number().int().safe().nonnegative(),
  perMinuteMinor: z.number().int().safe().nonnegative(),
  minimumFareMinor: z.number().int().safe().nonnegative(),
}).strict();

const tariffEstimateSchema = z.object({
  regionCode: z.string().trim().min(1).max(16),
  vehicleClass: z.string().trim().min(1).max(40),
  distanceMeters: z.number().int().safe().nonnegative(),
  durationSeconds: z.number().int().safe().nonnegative(),
}).strict();

const reviewSchema = z.object({
  decision: z.enum(["approve", "reject"]),
  note: z.string().trim().max(1000).optional(),
}).strict();

const documentReviewSchema = z.object({
  decision: z.enum(["approve", "reject"]),
  rejectionReason: z.string().trim().max(500).optional(),
}).strict();

async function authenticate(
  request: FastifyRequest,
  reply: FastifyReply,
  repository: PostgresAuthRepository,
): Promise<NonNullable<AuthenticatedRequestUser> | null> {
  const header = request.headers.authorization;
  const match = header ? /^Bearer ([A-Za-z0-9_-]{32,256})$/.exec(header) : null;
  const token = match?.[1];
  if (!token) {
    reply.code(401).send({ error: "unauthorized" });
    return null;
  }
  const user = await repository.authenticateAccessToken(token, new Date());
  if (!user) {
    reply.code(401).send({ error: "unauthorized" });
    return null;
  }
  return user;
}

function hasRole(user: NonNullable<AuthenticatedRequestUser>, role: string): boolean {
  return user.roles.includes(role as never) || user.roles.includes("system_admin");
}

function idempotencyKey(request: FastifyRequest): string | null {
  const value = request.headers["idempotency-key"];
  return typeof value === "string" && value.trim().length > 0 && value.length <= 128
    ? value.trim()
    : null;
}

export async function registerProtectedRoutes(
  app: FastifyInstance,
  dependencies: ProtectedRouteDependencies,
): Promise<void> {
  app.get("/v1/me", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    return {
      id: user.userId,
      phoneE164: user.phoneE164,
      preferredLanguage: user.preferredLanguage,
      roles: user.roles,
    };
  });

  app.post("/v1/auth/logout", async (request, reply) => {
    const header = request.headers.authorization;
    const match = header ? /^Bearer ([A-Za-z0-9_-]{32,256})$/.exec(header) : null;
    const token = match?.[1];
    if (!token) return reply.code(401).send({ error: "unauthorized" });
    await dependencies.auth.revokeSession(token, new Date());
    return reply.code(204).send();
  });


  app.get("/v1/campaigns", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    const roles: Array<"passenger" | "driver"> = [];
    if (hasRole(user, "passenger")) roles.push("passenger");
    if (hasRole(user, "driver")) roles.push("driver");
    if (roles.length === 0) return reply.code(403).send({ error: "forbidden" });
    const campaigns = await Promise.all(roles.map((audienceRole) =>
      dependencies.campaigns.listActiveCampaigns({
        authenticatedUserId: user.userId,
        audienceRoles,
        now: new Date(),
      }),
    ));
    const unique = new Map(campaigns.flat().map((campaign) => [campaign.id, campaign]));
    return { campaigns: [...unique.values()] };
  });

  app.post("/v1/campaigns/:campaignId/claim", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    const params = z.object({ campaignId: z.string().uuid() }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "invalid_request" });
    const audienceRoles: Array<"passenger" | "driver"> = [];
    if (hasRole(user, "passenger")) audienceRoles.push("passenger");
    if (hasRole(user, "driver")) audienceRoles.push("driver");
    if (audienceRoles.length === 0) return reply.code(403).send({ error: "forbidden" });
    try {
      const result = await dependencies.campaigns.claimCampaign({
        campaignId: params.data.campaignId,
        authenticatedUserId: user.userId,
        audienceRole,
        now: new Date(),
      });
      return reply.code(result.replayed ? 200 : 201).send(result);
    } catch {
      return reply.code(409).send({ error: "campaign_claim_rejected" });
    }
  });

  app.get("/v1/referrals", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    const code = await dependencies.campaigns.getReferralCode(user.userId);
    return { code };
  });

  app.post("/v1/referrals/attribute", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    const parsed = referralAttributionSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_request" });
    try {
      const referralId = await dependencies.campaigns.attributeReferral({
        authenticatedInviteeId: user.userId,
        referralCode: parsed.data.code,
        now: new Date(),
      });
      return reply.code(201).send({ referralId, status: "pending" });
    } catch {
      return reply.code(409).send({ error: "referral_attribution_rejected" });
    }
  });

  app.post("/v1/admin/campaigns", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "operations")) return reply.code(403).send({ error: "forbidden" });
    const parsed = campaignDraftSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_request" });
    try {
      const { imageUrl, ...fields } = parsed.data;
      const campaignId = await dependencies.campaigns.createDraft({
        ...fields,
        ...(imageUrl ? { imageUrl } : {}),
        startsAt: new Date(parsed.data.startsAt),
        endsAt: new Date(parsed.data.endsAt),
      }, user.userId);
      return reply.code(201).send({ campaignId, status: "draft" });
    } catch {
      return reply.code(409).send({ error: "campaign_create_rejected" });
    }
  });

  app.post("/v1/admin/campaigns/:campaignId/approve", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "operations")) return reply.code(403).send({ error: "forbidden" });
    const params = z.object({ campaignId: z.string().uuid() }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "invalid_request" });
    try {
      await dependencies.campaigns.approveCampaign(params.data.campaignId, user.userId, new Date());
      return reply.code(204).send();
    } catch {
      return reply.code(409).send({ error: "campaign_approval_rejected" });
    }
  });

  app.post("/v1/admin/campaigns/:campaignId/publish", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "operations")) return reply.code(403).send({ error: "forbidden" });
    const params = z.object({ campaignId: z.string().uuid() }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "invalid_request" });
    try {
      await dependencies.campaigns.publishCampaign(params.data.campaignId, user.userId, new Date());
      return reply.code(204).send();
    } catch {
      return reply.code(409).send({ error: "campaign_publish_rejected" });
    }
  });

  app.post("/v1/admin/campaigns/:campaignId/pause", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "operations")) return reply.code(403).send({ error: "forbidden" });
    const params = z.object({ campaignId: z.string().uuid() }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "invalid_request" });
    try {
      await dependencies.campaigns.pauseCampaign(params.data.campaignId, user.userId, new Date());
      return reply.code(204).send();
    } catch {
      return reply.code(409).send({ error: "campaign_pause_rejected" });
    }
  });

  app.post("/v1/admin/referrals/:referralId/review", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "operations")) return reply.code(403).send({ error: "forbidden" });
    const params = z.object({ referralId: z.string().uuid() }).safeParse(request.params);
    const parsed = referralReviewSchema.safeParse(request.body);
    if (!params.success || !parsed.success) return reply.code(400).send({ error: "invalid_request" });
    try {
      await dependencies.campaigns.reviewReferral({
        referralId: params.data.referralId,
        authenticatedOperationsId: user.userId,
        decision: parsed.data.decision,
        now: new Date(),
      });
      return reply.code(204).send();
    } catch {
      return reply.code(409).send({ error: "referral_review_rejected" });
    }
  });

  app.post("/v1/admin/dealers/:dealerId/drivers/:driverId/assign", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "operations")) return reply.code(403).send({ error: "forbidden" });
    const params = z.object({ dealerId: z.string().uuid(), driverId: z.string().uuid() }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "invalid_request" });
    try {
      const result = await dependencies.dealerWallet.assignDriver({
        ...params.data,
        authenticatedOperationsId: user.userId,
        now: new Date(),
      });
      return reply.code(result.replayed ? 200 : 201).send(result);
    } catch {
      return reply.code(409).send({ error: "dealer_assignment_rejected" });
    }
  });

  app.post("/v1/admin/dealer-assignments/:assignmentId/revoke", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "operations")) return reply.code(403).send({ error: "forbidden" });
    const params = z.object({ assignmentId: z.string().uuid() }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "invalid_request" });
    try {
      await dependencies.dealerWallet.revokeAssignment({
        assignmentId: params.data.assignmentId,
        authenticatedOperationsId: user.userId,
        now: new Date(),
      });
      return reply.code(204).send();
    } catch {
      return reply.code(409).send({ error: "dealer_assignment_revoke_rejected" });
    }
  });

  app.get("/v1/dealer/drivers", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "dealer")) return reply.code(403).send({ error: "forbidden" });
    const drivers = await dependencies.dealerWallet.listAssignedDrivers(user.userId);
    return { drivers };
  });

  app.get("/v1/dealer/wallet", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "dealer")) return reply.code(403).send({ error: "forbidden" });
    const balanceMinor = await dependencies.dealerWallet.getWalletBalance(user.userId, "dealer_clearing");
    return { balanceMinor, currency: "TRY" };
  });

  app.get("/v1/driver/wallet", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "driver")) return reply.code(403).send({ error: "forbidden" });
    const balanceMinor = await dependencies.dealerWallet.getWalletBalance(user.userId, "driver_available");
    return { balanceMinor, currency: "TRY" };
  });

  app.get("/v1/wallet/ledger", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    const query = z.object({
      accountKind: z.enum(["driver_available", "dealer_clearing"]),
      limit: z.coerce.number().int().min(1).max(100).default(50),
    }).safeParse(request.query);
    if (!query.success) return reply.code(400).send({ error: "invalid_request" });
    if (query.data.accountKind === "driver_available" && !hasRole(user, "driver")) {
      return reply.code(403).send({ error: "forbidden" });
    }
    if (query.data.accountKind === "dealer_clearing" && !hasRole(user, "dealer")) {
      return reply.code(403).send({ error: "forbidden" });
    }
    const entries = await dependencies.dealerWallet.getLedgerHistory({
      ownerUserId: user.userId,
      accountKind: query.data.accountKind,
      limit: query.data.limit,
    });
    return { entries };
  });

  app.get("/v1/dealer/drivers/:driverId/wallet/ledger", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "dealer")) return reply.code(403).send({ error: "forbidden" });
    const params = z.object({ driverId: z.string().uuid() }).safeParse(request.params);
    const query = z.object({ limit: z.coerce.number().int().min(1).max(100).default(50) }).safeParse(request.query);
    if (!params.success || !query.success) return reply.code(400).send({ error: "invalid_request" });
    if (!await dependencies.dealerWallet.canDealerAccessDriver(user.userId, params.data.driverId)) {
      return reply.code(404).send({ error: "driver_not_found" });
    }
    const entries = await dependencies.dealerWallet.getLedgerHistory({
      ownerUserId: params.data.driverId,
      accountKind: "driver_available",
      limit: query.data.limit,
    });
    return { entries };
  });

  app.post("/v1/driver/applications", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    try {
      const result = await dependencies.driverOnboarding.createOrGetApplication(user.userId, new Date());
      return reply.code(200).send(result);
    } catch {
      return reply.code(409).send({ error: "driver_application_rejected" });
    }
  });

  app.post("/v1/driver/applications/submit", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "driver")) return reply.code(403).send({ error: "forbidden" });
    try {
      await dependencies.driverOnboarding.submitApplication(user.userId, new Date());
      return reply.code(204).send();
    } catch {
      return reply.code(409).send({ error: "driver_application_submission_rejected" });
    }
  });

  app.post("/v1/driver/vehicles", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "driver")) return reply.code(403).send({ error: "forbidden" });
    const parsed = vehicleRegistrationSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_request" });
    try {
      const { modelYear, ...vehicleFields } = parsed.data;
      const vehicleId = await dependencies.driverOnboarding.createVehicle(user.userId, {
        ...vehicleFields,
        ...(modelYear !== undefined ? { modelYear } : {}),
      }, new Date());
      return reply.code(201).send({ vehicleId, approvalStatus: "pending" });
    } catch {
      return reply.code(409).send({ error: "vehicle_registration_rejected" });
    }
  });

  app.post("/v1/driver/vehicles/:vehicleId/activate", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "driver")) return reply.code(403).send({ error: "forbidden" });
    const params = z.object({ vehicleId: z.string().uuid() }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "invalid_request" });
    try {
      await dependencies.driverOnboarding.activateOwnVehicle(user.userId, params.data.vehicleId, new Date());
      return reply.code(204).send();
    } catch {
      return reply.code(409).send({ error: "vehicle_activation_rejected" });
    }
  });

  app.post("/v1/driver/documents/upload-intent", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "driver")) return reply.code(403).send({ error: "forbidden" });
    const parsed = documentUploadIntentSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_request" });
    if (!dependencies.documentStorage) return reply.code(503).send({ error: "private_document_storage_not_configured" });
    try {
      const intent = await dependencies.driverOnboarding.createDocumentUploadIntent({
        authenticatedDriverId: user.userId,
        ...parsed.data,
        now: new Date(),
        storage: dependencies.documentStorage,
      });
      return reply.code(200).send(intent);
    } catch {
      return reply.code(409).send({ error: "document_upload_intent_rejected" });
    }
  });

  app.post("/v1/driver/documents/finalize", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "driver")) return reply.code(403).send({ error: "forbidden" });
    const parsed = documentFinalizeSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_request" });
    if (!dependencies.documentStorage) return reply.code(503).send({ error: "private_document_storage_not_configured" });
    try {
      const documentId = await dependencies.driverOnboarding.finalizeDocumentUpload({
        authenticatedDriverId: user.userId,
        documentType: parsed.data.documentType as DriverDocumentType,
        objectKey: parsed.data.objectKey,
        now: new Date(),
        storage: dependencies.documentStorage,
      });
      return reply.code(201).send({ documentId, status: "pending_review" });
    } catch {
      return reply.code(409).send({ error: "document_finalize_rejected" });
    }
  });

  app.post("/v1/admin/driver-applications/:applicationId/start-review", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "operations")) return reply.code(403).send({ error: "forbidden" });
    const params = z.object({ applicationId: z.string().uuid() }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "invalid_request" });
    try {
      await dependencies.driverReviews.beginReview(params.data.applicationId, user.userId, new Date());
      return reply.code(204).send();
    } catch {
      return reply.code(409).send({ error: "driver_review_start_rejected" });
    }
  });

  app.get("/v1/rides/:rideId/messages", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    const params = z.object({ rideId: z.string().uuid() }).safeParse(request.params);
    const query = z.object({ limit: z.coerce.number().int().min(1).max(100).default(50) }).safeParse(request.query);
    if (!params.success || !query.success) return reply.code(400).send({ error: "invalid_request" });
    try {
      const messages = await dependencies.messaging?.repository.getMessages({
        rideId: params.data.rideId,
        authenticatedUserId: user.userId,
        limit: query.data.limit,
      });
      if (!messages) return reply.code(503).send({ error: "messaging_not_configured" });
      return { messages };
    } catch {
      return reply.code(403).send({ error: "message_history_forbidden" });
    }
  });

  app.post("/v1/rides/:rideId/messages", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    const params = z.object({ rideId: z.string().uuid() }).safeParse(request.params);
    const parsed = messageSchema.safeParse(request.body);
    const key = idempotencyKey(request);
    if (!params.success || !parsed.success || !key) return reply.code(400).send({ error: "invalid_request" });
    if (!dependencies.messaging) return reply.code(503).send({ error: "messaging_not_configured" });
    try {
      const message = await dependencies.messaging.repository.sendMessage({
        rideId: params.data.rideId,
        authenticatedSenderId: user.userId,
        body: parsed.data.body,
        idempotencyKey: key,
        now: new Date(),
        ...(dependencies.messaging.translator ? { translator: dependencies.messaging.translator } : {}),
      });
      return reply.code(201).send({ message });
    } catch {
      return reply.code(409).send({ error: "message_send_rejected" });
    }
  });

  app.post("/v1/admin/meter-devices", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "operations")) return reply.code(403).send({ error: "forbidden" });
    const parsed = meterDeviceRegistrationSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_request" });
    try {
      const id = await dependencies.meterEvidence?.repository.registerDevice(parsed.data, user.userId);
      if (!id) return reply.code(503).send({ error: "meter_provider_not_configured" });
      return reply.code(201).send({ meterDeviceId: id, status: "pending" });
    } catch {
      return reply.code(409).send({ error: "meter_device_registration_rejected" });
    }
  });

  app.post("/v1/admin/meter-devices/:meterDeviceId/approve", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "operations")) return reply.code(403).send({ error: "forbidden" });
    const params = z.object({ meterDeviceId: z.string().uuid() }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "invalid_request" });
    if (!dependencies.meterEvidence) return reply.code(503).send({ error: "meter_provider_not_configured" });
    try {
      await dependencies.meterEvidence.repository.approveDevice(params.data.meterDeviceId, user.userId, new Date());
      return reply.code(204).send();
    } catch {
      return reply.code(409).send({ error: "meter_device_approval_rejected" });
    }
  });

  app.post("/v1/rides/:rideId/meter-completion", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "driver")) return reply.code(403).send({ error: "forbidden" });
    const params = z.object({ rideId: z.string().uuid() }).safeParse(request.params);
    const parsed = meterCompletionSchema.safeParse(request.body);
    if (!params.success || !parsed.success) return reply.code(400).send({ error: "invalid_request" });
    if (!dependencies.meterEvidence) return reply.code(503).send({ error: "meter_provider_not_configured" });
    try {
      const result = await dependencies.meterEvidence.repository.completeRideWithMeterEvidence({
        rideId: params.data.rideId,
        authenticatedDriverId: user.userId,
        reading: {
          ...parsed.data,
          capturedAt: new Date(parsed.data.capturedAt),
        },
        verifier: dependencies.meterEvidence.verifier,
        now: new Date(),
      });
      return reply.code(200).send(result);
    } catch {
      return reply.code(409).send({ error: "meter_evidence_rejected" });
    }
  });

  app.get("/v1/tariffs/current", async (request, reply) => {
    const query = z.object({
      regionCode: z.string().trim().min(1).max(16),
      vehicleClass: z.string().trim().min(1).max(40),
    }).safeParse(request.query);
    if (!query.success) return reply.code(400).send({ error: "invalid_request" });
    const tariff = await dependencies.tariffs.getCurrentTariff(
      query.data.regionCode,
      query.data.vehicleClass,
      new Date(),
    );
    return tariff ? { tariff } : reply.code(404).send({ error: "tariff_not_found" });
  });

  app.post("/v1/tariffs/estimate", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "passenger") && !hasRole(user, "driver")) {
      return reply.code(403).send({ error: "forbidden" });
    }
    const parsed = tariffEstimateSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_request" });
    const now = new Date();
    const tariff = await dependencies.tariffs.getCurrentTariff(
      parsed.data.regionCode,
      parsed.data.vehicleClass,
      now,
    );
    if (!tariff) return reply.code(404).send({ error: "tariff_not_found" });
    return {
      estimate: estimateFare(tariff, {
        distanceMeters: parsed.data.distanceMeters,
        durationSeconds: parsed.data.durationSeconds,
        at: now,
      }),
      disclaimer: "This is a non-binding estimate only. Final passenger fare is the amount recorded by the approved taximeter and Taxi Financial Device.",
    };
  });

  app.post("/v1/admin/tariffs", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "operations")) return reply.code(403).send({ error: "forbidden" });
    const parsed = tariffDraftSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_request" });
    try {
      const { effectiveUntil, ...draftFields } = parsed.data;
      const id = await dependencies.tariffs.createDraft({
        ...draftFields,
        effectiveFrom: new Date(parsed.data.effectiveFrom),
        ...(effectiveUntil ? { effectiveUntil: new Date(effectiveUntil) } : {}),
      }, user.userId);
      return reply.code(201).send({ tariffId: id, status: "draft" });
    } catch {
      return reply.code(409).send({ error: "tariff_draft_rejected" });
    }
  });

  app.post("/v1/admin/tariffs/:tariffId/approve", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "operations")) return reply.code(403).send({ error: "forbidden" });
    const params = z.object({ tariffId: z.string().uuid() }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "invalid_request" });
    try {
      await dependencies.tariffs.approveDraft(params.data.tariffId, user.userId, new Date());
      return reply.code(204).send();
    } catch {
      return reply.code(409).send({ error: "tariff_approval_rejected" });
    }
  });

  app.post("/v1/admin/tariffs/:tariffId/publish", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "operations")) return reply.code(403).send({ error: "forbidden" });
    const params = z.object({ tariffId: z.string().uuid() }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "invalid_request" });
    try {
      await dependencies.tariffs.publishApproved(params.data.tariffId, user.userId, new Date());
      return reply.code(204).send();
    } catch {
      return reply.code(409).send({ error: "tariff_publication_rejected" });
    }
  });

  app.get("/v1/notifications", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    const query = z.object({ limit: z.coerce.number().int().min(1).max(100).default(30) }).safeParse(request.query);
    if (!query.success) return reply.code(400).send({ error: "invalid_request" });
    const notifications = await dependencies.notifications.getInbox(user.userId, query.data.limit);
    return { notifications };
  });

  app.post("/v1/notifications/:notificationId/read", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    const params = z.object({ notificationId: z.string().uuid() }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "invalid_request" });
    const marked = await dependencies.notifications.markRead(user.userId, params.data.notificationId, new Date());
    return marked ? reply.code(204).send() : reply.code(404).send({ error: "notification_not_found" });
  });

  app.get("/v1/driver/offers", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "driver")) return reply.code(403).send({ error: "forbidden" });
    const offers = await dependencies.rideDispatch.listActiveOffers(user.userId, new Date());
    return { offers };
  });

  app.get("/v1/rides", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    const query = z.object({ limit: z.coerce.number().int().min(1).max(100).default(30) }).safeParse(request.query);
    if (!query.success) return reply.code(400).send({ error: "invalid_request" });
    const rides = await dependencies.rideLifecycle.listRides(user.userId, query.data.limit);
    return { rides };
  });

  app.get("/v1/rides/:rideId", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    const params = z.object({ rideId: z.string().uuid() }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "invalid_request" });
    const ride = await dependencies.rideLifecycle.getRide(params.data.rideId, user.userId);
    return ride ? { ride } : reply.code(404).send({ error: "ride_not_found" });
  });

  app.post("/v1/rides/:rideId/arrived", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "driver")) return reply.code(403).send({ error: "forbidden" });
    const params = z.object({ rideId: z.string().uuid() }).safeParse(request.params);
    const key = idempotencyKey(request);
    if (!params.success || !key) return reply.code(400).send({ error: "invalid_request" });
    try {
      const result = await dependencies.rideLifecycle.markDriverArrived({
        rideId: params.data.rideId,
        authenticatedDriverId: user.userId,
        idempotencyKey: key,
        now: new Date(),
      });
      return reply.code(200).send(result);
    } catch {
      return reply.code(409).send({ error: "driver_arrival_rejected" });
    }
  });

  app.post("/v1/rides/:rideId/start", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "driver")) return reply.code(403).send({ error: "forbidden" });
    const params = z.object({ rideId: z.string().uuid() }).safeParse(request.params);
    const key = idempotencyKey(request);
    if (!params.success || !key) return reply.code(400).send({ error: "invalid_request" });
    try {
      const result = await dependencies.rideLifecycle.startRide({
        rideId: params.data.rideId,
        authenticatedDriverId: user.userId,
        idempotencyKey: key,
        now: new Date(),
      });
      return reply.code(200).send(result);
    } catch {
      return reply.code(409).send({ error: "ride_start_rejected" });
    }
  });

  app.post("/v1/rides/:rideId/cancel", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "passenger") && !hasRole(user, "driver")) {
      return reply.code(403).send({ error: "forbidden" });
    }
    const params = z.object({ rideId: z.string().uuid() }).safeParse(request.params);
    const parsed = cancelRideSchema.safeParse(request.body);
    const key = idempotencyKey(request);
    if (!params.success || !parsed.success || !key) return reply.code(400).send({ error: "invalid_request" });
    try {
      const result = await dependencies.rideLifecycle.cancelRide({
        rideId: params.data.rideId,
        authenticatedActorId: user.userId,
        idempotencyKey: key,
        reason: parsed.data.reason,
        now: new Date(),
      });
      return reply.code(200).send(result);
    } catch {
      return reply.code(409).send({ error: "ride_cancellation_rejected" });
    }
  });

  app.post("/v1/rides", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "passenger")) return reply.code(403).send({ error: "forbidden" });
    const key = idempotencyKey(request);
    const parsed = rideRequestSchema.safeParse(request.body);
    if (!key || !parsed.success) return reply.code(400).send({ error: "invalid_request" });
    try {
      const result = await dependencies.rideRequests.createRideRequest({
        authenticatedPassengerId: user.userId,
        pickup: parsed.data.pickup,
        ...(parsed.data.destination ? { destination: parsed.data.destination } : {}),
        idempotencyKey: key,
        now: new Date(),
      });
      const offersCreated = await dependencies.rideDispatch.createOffersForRide(result.rideId, new Date());
      return reply.code(result.replayed ? 200 : 201).send({ ...result, offersCreated });
    } catch (error) {
      return reply.code(409).send({
        error: error instanceof Error && error.message.includes("active ride")
          ? "active_ride_exists"
          : "ride_request_rejected",
      });
    }
  });

  app.post("/v1/rides/:rideId/accept", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "driver")) return reply.code(403).send({ error: "forbidden" });
    const params = z.object({ rideId: z.string().uuid() }).safeParse(request.params);
    const key = idempotencyKey(request);
    if (!params.success || !key) return reply.code(400).send({ error: "invalid_request" });
    try {
      const result = await dependencies.rideDispatch.acceptRide({
        rideId: params.data.rideId,
        authenticatedDriverId: user.userId,
        idempotencyKey: key,
        now: new Date(),
      });
      return reply.code(200).send(result);
    } catch {
      return reply.code(409).send({ error: "ride_acceptance_rejected" });
    }
  });

  app.post("/v1/driver/location-consent", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "driver")) return reply.code(403).send({ error: "forbidden" });
    const parsed = consentSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_request" });
    await dependencies.locations.setLocationConsent(user.userId, parsed.data.granted);
    return reply.code(204).send();
  });

  app.post("/v1/driver/presence", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "driver")) return reply.code(403).send({ error: "forbidden" });
    const parsed = presenceSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_request" });
    try {
      if (parsed.data.status === "online") {
        if (!parsed.data.vehicleId) return reply.code(400).send({ error: "vehicle_required" });
        await dependencies.locations.setOnline(user.userId, parsed.data.vehicleId);
      } else {
        await dependencies.locations.setOffline(user.userId);
      }
      return reply.code(204).send();
    } catch {
      return reply.code(409).send({ error: "presence_change_rejected" });
    }
  });

  app.post("/v1/driver/location", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "driver")) return reply.code(403).send({ error: "forbidden" });
    const parsed = locationSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_request" });
    try {
      await dependencies.locations.updateLocation(user.userId, {
        ...parsed.data,
        recordedAt: new Date(),
      }, {
        now: new Date(),
        maxAccuracyMeters: 100,
        maxFutureSkewSeconds: 5,
        maxAgeSeconds: 30,
      });
      return reply.code(204).send();
    } catch {
      return reply.code(409).send({ error: "location_update_rejected" });
    }
  });

  app.post("/v1/dealer/drivers/:driverId/wallet/topups", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "dealer")) return reply.code(403).send({ error: "forbidden" });
    const params = z.object({ driverId: z.string().uuid() }).safeParse(request.params);
    const parsed = topUpSchema.safeParse(request.body);
    const key = idempotencyKey(request);
    if (!params.success || !parsed.success || !key) return reply.code(400).send({ error: "invalid_request" });
    const authorization: AuthorizationContext = {
      actorId: user.userId,
      roles: user.roles,
      permission: "wallet:top_up",
    };
    try {
      const result = await topUpDriverWallet({
        dealerId: user.userId,
        driverId: params.data.driverId,
        amountMinor: parsed.data.amountMinor,
        externalReference: parsed.data.externalReference,
        idempotencyKey: key,
      }, authorization, dependencies.walletTopUps);
      return reply.code(result.replayed ? 200 : 201).send(result);
    } catch {
      return reply.code(409).send({ error: "wallet_topup_rejected" });
    }
  });

  app.post("/v1/wallet/provision", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    try {
      const accounts = await dependencies.walletProvisioning.ensureOwnWalletAccounts(user.userId);
      return reply.code(200).send({ accounts });
    } catch {
      return reply.code(403).send({ error: "wallet_not_eligible" });
    }
  });

  app.post("/v1/admin/driver-applications/:applicationId/review", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "operations")) return reply.code(403).send({ error: "forbidden" });
    const params = z.object({ applicationId: z.string().uuid() }).safeParse(request.params);
    const parsed = reviewSchema.safeParse(request.body);
    if (!params.success || !parsed.success) return reply.code(400).send({ error: "invalid_request" });
    try {
      const result = await dependencies.driverReviews.reviewApplication({
        applicationId: params.data.applicationId,
        authenticatedReviewerId: user.userId,
        decision: parsed.data.decision,
        ...(parsed.data.note !== undefined ? { note: parsed.data.note } : {}),
        now: new Date(),
      });
      return reply.code(200).send(result);
    } catch {
      return reply.code(409).send({ error: "driver_review_rejected" });
    }
  });

  app.post("/v1/admin/driver-documents/:documentId/review", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "operations")) return reply.code(403).send({ error: "forbidden" });
    const params = z.object({ documentId: z.string().uuid() }).safeParse(request.params);
    const parsed = documentReviewSchema.safeParse(request.body);
    if (!params.success || !parsed.success) return reply.code(400).send({ error: "invalid_request" });
    try {
      await dependencies.driverReviews.reviewDocument({
        documentId: params.data.documentId,
        authenticatedReviewerId: user.userId,
        decision: parsed.data.decision,
        ...(parsed.data.rejectionReason !== undefined ? { rejectionReason: parsed.data.rejectionReason } : {}),
        now: new Date(),
      });
      return reply.code(204).send();
    } catch {
      return reply.code(409).send({ error: "document_review_rejected" });
    }
  });

  app.post("/v1/admin/vehicles/:vehicleId/review", async (request, reply) => {
    const user = await authenticate(request, reply, dependencies.auth);
    if (!user) return;
    if (!hasRole(user, "operations")) return reply.code(403).send({ error: "forbidden" });
    const params = z.object({ vehicleId: z.string().uuid() }).safeParse(request.params);
    const parsed = reviewSchema.safeParse(request.body);
    if (!params.success || !parsed.success) return reply.code(400).send({ error: "invalid_request" });
    try {
      await dependencies.driverReviews.reviewVehicle({
        vehicleId: params.data.vehicleId,
        authenticatedReviewerId: user.userId,
        decision: parsed.data.decision,
        ...(parsed.data.note !== undefined ? { note: parsed.data.note } : {}),
        now: new Date(),
      });
      return reply.code(204).send();
    } catch {
      return reply.code(409).send({ error: "vehicle_review_rejected" });
    }
  });
}
