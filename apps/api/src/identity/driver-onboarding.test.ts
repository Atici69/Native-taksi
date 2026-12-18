import assert from "node:assert/strict";
import test from "node:test";
import type { Pool, PoolClient } from "pg";
import { PostgresDriverOnboardingRepository } from "./driver-onboarding.js";
import type { PrivateDocumentStorageProvider } from "./private-document-storage.js";

const now = new Date("2026-12-17T12:00:00.000Z");
const requiredTypes = [
  "identity", "driving_license", "vehicle_registration", "ibb_working_license_qr",
];

function fakePool(options: { existingApplication?: boolean; missingDocuments?: boolean; intentStatus?: string; existingHash?: string; driverCardNumber?: string | null; driverCardDocument?: boolean } = {}) {
  const calls: string[] = [];
  const client = {
    query: async (sql: string) => {
      calls.push(sql);
      if (sql.includes("FROM app_users")) return { rows: [{}], rowCount: 1 };
      if (sql.includes("FROM driver_applications WHERE user_id")) {
        return options.existingApplication
          ? { rows: [{ id: "application-1", status: "draft", driver_card_number: options.driverCardNumber === undefined ? "DC1234" : options.driverCardNumber }], rowCount: 1 }
          : { rows: [], rowCount: 0 };
      }
      if (sql.includes("INSERT INTO driver_applications")) return { rows: [{ id: "application-1", status: "draft" }], rowCount: 1 };
      if (sql.includes("SELECT DISTINCT document_type::text FROM driver_application_documents")) {
        const types = options.missingDocuments ? requiredTypes.slice(1) : [...requiredTypes];
        if (options.driverCardDocument) types.push("driver_card");
        return { rows: types.map((document_type) => ({ document_type })), rowCount: types.length };
      }
      if (sql.includes("FROM vehicles WHERE driver_user_id")) return { rows: [{}], rowCount: 1 };
      if (sql.includes("INSERT INTO vehicles")) return { rows: [{ id: "vehicle-1" }], rowCount: 1 };
      if (sql.includes("FROM driver_document_upload_intents")) return { rows: [{ id: "intent-1", application_id: "application-1", document_type: "identity", expected_content_type: "application/pdf", maximum_size_bytes: 2048, expires_at: new Date(now.getTime() + 300_000), status: options.intentStatus ?? "issued" }], rowCount: 1 };
      if (sql.includes("SELECT 1 FROM driver_applications WHERE id = $1")) return { rows: [{}], rowCount: 1 };
      if (sql.includes("INSERT INTO driver_application_documents")) return { rows: [{ id: "document-1" }], rowCount: 1 };
      if (sql.includes("SELECT id::text, content_sha256 FROM driver_application_documents")) {
        return { rows: [{ id: "document-1", content_sha256: options.existingHash ?? "a".repeat(64) }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    },
    release: () => undefined,
  } as unknown as PoolClient;
  const pool = {
    connect: async () => client,
    query: async (sql: string) => {
      calls.push(sql);
      if (sql.includes("SELECT document_type, status::text, expires_at FROM driver_document_upload_intents")) {
        return { rows: [{
          document_type: "identity",
          status: options.intentStatus ?? "issued",
          expires_at: new Date(now.getTime() + 300_000),
        }], rowCount: 1 };
      }
      if (sql.includes("SELECT id::text FROM driver_applications")) return { rows: [{ id: "application-1" }], rowCount: 1 };
      if (sql.includes("INSERT INTO driver_document_upload_intents")) return { rows: [], rowCount: 1 };
      return { rows: [{}], rowCount: 1 };
    },
  } as unknown as Pool;
  return { pool, calls };
}

const storage: PrivateDocumentStorageProvider = {
  createUploadIntent: async () => ({
    objectKey: "drivers/driver-1/identity/file-01",
    uploadUrl: "https://private-storage.example/upload/signed",
    expiresAt: new Date(now.getTime() + 300_000),
  }),
  verifyUploadedObject: async ({ objectKey }) => ({
    objectKey,
    sha256: "a".repeat(64),
    contentType: "application/pdf",
    sizeBytes: 1024,
  }),
};

test("driver can create application and driver role is granted for pending mode", async () => {
  const { pool, calls } = fakePool();
  const result = await new PostgresDriverOnboardingRepository(pool).createOrGetApplication("driver-1", now);
  assert.deepEqual(result, { applicationId: "application-1", status: "draft" });
  assert.ok(calls.some((sql) => sql.includes("INSERT INTO user_roles")));
});

test("driver can save a normalized driver card number on a draft application", async () => {
  const { pool, calls } = fakePool({ existingApplication: true });
  await new PostgresDriverOnboardingRepository(pool).setDriverCardNumber("driver-1", " ab 1234 ", now);
  assert.ok(calls.some((sql) => sql.includes("UPDATE driver_applications SET driver_card_number")));
  assert.ok(calls.some((sql) => sql.includes("driver.card_number_updated")));
});

test("driver can register vehicle details in an editable application", async () => {
  const { pool, calls } = fakePool({ existingApplication: true });
  const id = await new PostgresDriverOnboardingRepository(pool).createVehicle("driver-1", {
    plateNumber: "34 abc 123",
    make: "Toyota",
    model: "Corolla",
    modelYear: 2022,
  }, now);
  assert.equal(id, "vehicle-1");
  assert.ok(calls.some((sql) => sql.includes("INSERT INTO vehicles")));
});

test("private upload intent enforces file type size and owner scoped object key", async () => {
  const { pool } = fakePool({ existingApplication: true });
  const repository = new PostgresDriverOnboardingRepository(pool);
  const intent = await repository.createDocumentUploadIntent({
    authenticatedDriverId: "driver-1",
    documentType: "identity",
    contentType: "application/pdf",
    sizeBytes: 1024,
    now,
    storage,
  });
  assert.ok(intent.uploadUrl.startsWith("https://"));
  await assert.rejects(repository.createDocumentUploadIntent({
    authenticatedDriverId: "driver-1",
    documentType: "identity",
    contentType: "application/x-msdownload",
    sizeBytes: 1024,
    now,
    storage,
  }), /upload request is invalid/);
});

test("private upload intent rejects path traversal object keys", async () => {
  const { pool } = fakePool({ existingApplication: true });
  const unsafeStorage: PrivateDocumentStorageProvider = {
    ...storage,
    createUploadIntent: async () => ({
      objectKey: "drivers/driver-1/../another-driver/file-01",
      uploadUrl: "https://private-storage.example/upload/signed",
      expiresAt: new Date(now.getTime() + 300_000),
    }),
  };
  await assert.rejects(new PostgresDriverOnboardingRepository(pool).createDocumentUploadIntent({
    authenticatedDriverId: "driver-1",
    documentType: "identity",
    contentType: "application/pdf",
    sizeBytes: 1024,
    now,
    storage: unsafeStorage,
  }), /invalid upload intent/);
});

test("finalize upload stores only verified private object metadata and hash", async () => {
  const { pool, calls } = fakePool({ existingApplication: true });
  const id = await new PostgresDriverOnboardingRepository(pool).finalizeDocumentUpload({
    authenticatedDriverId: "driver-1",
    documentType: "identity",
    objectKey: "drivers/driver-1/identity/file-01",
    now,
    storage,
  });
  assert.equal(id, "document-1");
  assert.ok(calls.some((sql) => sql.includes("INSERT INTO driver_application_documents")));
});

test("repeated finalization rejects a changed object hash", async () => {
  const { pool } = fakePool({
    existingApplication: true,
    intentStatus: "finalized",
    existingHash: "a".repeat(64),
  });
  const changedStorage: PrivateDocumentStorageProvider = {
    ...storage,
    verifyUploadedObject: async ({ objectKey }) => ({
      objectKey,
      sha256: "b".repeat(64),
      contentType: "application/pdf",
      sizeBytes: 1024,
    }),
  };
  await assert.rejects(new PostgresDriverOnboardingRepository(pool).finalizeDocumentUpload({
    authenticatedDriverId: "driver-1",
    documentType: "identity",
    objectKey: "drivers/driver-1/identity/file-01",
    now,
    storage: changedStorage,
  }), /no longer matches its verified content hash/);
});

test("application submission requires every mandatory document and a vehicle", async () => {
  const { pool, calls } = fakePool({ existingApplication: true });
  await new PostgresDriverOnboardingRepository(pool).submitApplication("driver-1", now);
  assert.ok(calls.some((sql) => sql.includes("status = 'submitted'")));
  const missing = fakePool({ missingDocuments: true, existingApplication: true });
  await assert.rejects(new PostgresDriverOnboardingRepository(missing.pool).submitApplication("driver-1", now), /Required documents are missing/);
});

test("application can use either a driver card upload or a card number", async () => {
  const uploaded = fakePool({
    existingApplication: true,
    driverCardNumber: null,
    driverCardDocument: true,
  });
  await new PostgresDriverOnboardingRepository(uploaded.pool).submitApplication("driver-1", now);

  const missing = fakePool({
    existingApplication: true,
    driverCardNumber: null,
    driverCardDocument: false,
  });
  await assert.rejects(
    new PostgresDriverOnboardingRepository(missing.pool).submitApplication("driver-1", now),
    /driver card upload or driver card number is required/,
  );
});

test("only the driver's own approved vehicle can be activated", async () => {
  const { pool, calls } = fakePool();
  await new PostgresDriverOnboardingRepository(pool).activateOwnVehicle("driver-1", "vehicle-1", now);
  assert.ok(calls.some((sql) => sql.includes("UPDATE vehicles SET is_active = true")));
});

test("repeated document finalization returns the existing document without duplicate metadata", async () => {
  const { pool, calls } = fakePool({ existingApplication: true, intentStatus: "finalized" });
  const id = await new PostgresDriverOnboardingRepository(pool).finalizeDocumentUpload({
    authenticatedDriverId: "driver-1",
    documentType: "identity",
    objectKey: "drivers/driver-1/identity/file-01",
    now,
    storage,
  });
  assert.equal(id, "document-1");
  assert.ok(!calls.some((sql) => sql.includes("INSERT INTO driver_application_documents")));
});
