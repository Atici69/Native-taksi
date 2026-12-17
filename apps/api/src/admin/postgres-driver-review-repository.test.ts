import assert from "node:assert/strict";
import test from "node:test";
import type { Pool, PoolClient } from "pg";
import { PostgresDriverReviewRepository } from "./postgres-driver-review-repository.js";

const now = new Date("2026-12-17T12:00:00.000Z");
const requiredDocuments = [
  "identity", "driving_license", "vehicle_registration", "commercial_taxi_authorization",
].map((document_type) => ({ document_type, status: "approved" }));

function fakePool(options: {
  reviewer?: boolean;
  applicationStatus?: string;
  documents?: Array<{ document_type: string; status: string }>;
  vehicle?: boolean;
  activeRide?: boolean;
  documentStatus?: string;
} = {}) {
  const calls: string[] = [];
  const client = {
    query: async (sql: string) => {
      calls.push(sql);
      if (sql.includes("FROM user_roles")) return { rows: options.reviewer === false ? [] : [{}], rowCount: options.reviewer === false ? 0 : 1 };
      if (sql.includes("FROM driver_applications WHERE id")) return {
        rows: options.applicationStatus === "missing" ? [] : [{
          user_id: "driver-1", status: options.applicationStatus ?? "under_review",
        }],
        rowCount: options.applicationStatus === "missing" ? 0 : 1,
      };
      if (sql.includes("FROM vehicles WHERE driver_user_id")) return { rows: options.vehicle === false ? [] : [{}], rowCount: options.vehicle === false ? 0 : 1 };
      if (sql.includes("FROM driver_application_documents d")) return { rows: [{ application_id: "application-1", status: options.documentStatus ?? "pending" }], rowCount: 1 };
      if (sql.includes("FROM driver_application_documents")) return { rows: options.documents ?? requiredDocuments, rowCount: (options.documents ?? requiredDocuments).length };
      if (sql.includes("FROM vehicles WHERE id")) return { rows: [{ driver_user_id: "driver-1" }], rowCount: 1 };
      if (sql.includes("FROM rides WHERE vehicle_id")) return { rows: options.activeRide ? [{}] : [], rowCount: options.activeRide ? 1 : 0 };
      return { rows: [], rowCount: 1 };
    },
    release: () => undefined,
  } as unknown as PoolClient;
  return {
    pool: { connect: async () => client } as unknown as Pool,
    calls,
  };
}

test("operations can approve a driver only after all required documents and vehicle approval", async () => {
  const { pool, calls } = fakePool();
  const result = await new PostgresDriverReviewRepository(pool).reviewApplication({
    applicationId: "application-1",
    authenticatedReviewerId: "operations-1",
    decision: "approve",
    now,
  });
  assert.equal(result.status, "approved");
  assert.ok(calls.some((sql) => sql.includes("INSERT INTO driver_review_actions")));
  assert.ok(calls.some((sql) => sql.includes("INSERT INTO audit_events")));
  assert.ok(calls.includes("COMMIT"));
});

test("review rejects missing documents, unapproved vehicles and non-operations actors", async () => {
  const missing = fakePool({ documents: requiredDocuments.filter((doc) => doc.document_type !== "identity") });
  await assert.rejects(new PostgresDriverReviewRepository(missing.pool).reviewApplication({
    applicationId: "application-1", authenticatedReviewerId: "operations-1", decision: "approve", now,
  }), /identity/);
  const noVehicle = fakePool({ vehicle: false });
  await assert.rejects(new PostgresDriverReviewRepository(noVehicle.pool).reviewApplication({
    applicationId: "application-1", authenticatedReviewerId: "operations-1", decision: "approve", now,
  }), /approved active commercial vehicle/);
  const unauthorized = fakePool({ reviewer: false });
  await assert.rejects(new PostgresDriverReviewRepository(unauthorized.pool).reviewApplication({
    applicationId: "application-1", authenticatedReviewerId: "support-1", decision: "approve", now,
  }), /Forbidden/);
});

test("rejection requires a reason and only under-review applications can be decided", async () => {
  const { pool } = fakePool();
  await assert.rejects(new PostgresDriverReviewRepository(pool).reviewApplication({
    applicationId: "application-1", authenticatedReviewerId: "operations-1", decision: "reject", now,
  }), /rejection reason/);
  const submitted = fakePool({ applicationStatus: "submitted" });
  await assert.rejects(new PostgresDriverReviewRepository(submitted.pool).reviewApplication({
    applicationId: "application-1", authenticatedReviewerId: "operations-1", decision: "approve", now,
  }), /under review/);
});

test("document review accepts only pending documents", async () => {
  const { pool, calls } = fakePool();
  await new PostgresDriverReviewRepository(pool).reviewDocument({
    documentId: "document-1", authenticatedReviewerId: "operations-1", decision: "approve", now,
  });
  assert.ok(calls.some((sql) => sql.includes("UPDATE driver_application_documents SET status")));
  const decided = fakePool({ documentStatus: "approved" });
  await assert.rejects(new PostgresDriverReviewRepository(decided.pool).reviewDocument({
    documentId: "document-1", authenticatedReviewerId: "operations-1", decision: "approve", now,
  }), /pending document/);
});

test("vehicle rejection is blocked while the vehicle is on an active ride", async () => {
  const { pool } = fakePool({ activeRide: true });
  await assert.rejects(new PostgresDriverReviewRepository(pool).reviewVehicle({
    vehicleId: "vehicle-1", authenticatedReviewerId: "operations-1",
    decision: "reject", note: "Invalid permit", now,
  }), /active ride/);
});
