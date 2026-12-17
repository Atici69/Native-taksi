import type { Pool } from "pg";

export type DriverReviewDecision = "approve" | "reject";

export interface DriverApplicationReviewResult {
  applicationId: string;
  status: "approved" | "rejected";
  reviewedAt: Date;
}

const requiredDocumentTypes = [
  "identity",
  "driving_license",
  "vehicle_registration",
  "commercial_taxi_authorization",
] as const;

export class PostgresDriverReviewRepository {
  constructor(private readonly pool: Pool) {}

  async beginReview(applicationId: string, authenticatedReviewerId: string, now: Date): Promise<void> {
    if (!applicationId.trim() || !authenticatedReviewerId.trim() || !Number.isFinite(now.getTime())) {
      throw new TypeError("Driver review start command is invalid.");
    }
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const reviewer = await client.query(
        "SELECT 1 FROM user_roles WHERE user_id = $1 AND role IN ('operations', 'system_admin') LIMIT 1",
        [authenticatedReviewerId],
      );
      if (reviewer.rowCount !== 1) throw new Error("Forbidden: driver review permission is required.");
      const updated = await client.query(
        "UPDATE driver_applications SET status = 'under_review', updated_at = $3 WHERE id = $1 AND status = 'submitted' RETURNING user_id::text",
        [applicationId, authenticatedReviewerId, now],
      );
      if (updated.rowCount !== 1) throw new Error("Only a submitted application can enter review.");
      await client.query(
        "INSERT INTO driver_application_events (application_id, actor_user_id, previous_status, next_status, note, occurred_at) VALUES ($1, $2, 'submitted', 'under_review', 'Operations review started', $3)",
        [applicationId, authenticatedReviewerId, now],
      );
      await client.query(
        "INSERT INTO audit_events (actor_user_id, event_type, entity_type, entity_id, event_data, occurred_at) VALUES ($1, 'driver.application_review_started', 'driver_application', $2, '{}'::jsonb, $3)",
        [authenticatedReviewerId, applicationId, now],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async reviewApplication(input: {
    applicationId: string;
    authenticatedReviewerId: string;
    decision: DriverReviewDecision;
    note?: string;
    now: Date;
  }): Promise<DriverApplicationReviewResult> {
    if (!input.applicationId.trim() || !input.authenticatedReviewerId.trim() ||
      !Number.isFinite(input.now.getTime())) {
      throw new TypeError("Driver review command is invalid.");
    }
    const note = input.note?.trim();
    if (input.decision === "reject" && (!note || note.length > 1000)) {
      throw new TypeError("A rejection reason of at most 1000 characters is required.");
    }

    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const reviewer = await client.query(
        "SELECT 1 FROM user_roles WHERE user_id = $1 AND role IN ('operations', 'system_admin') LIMIT 1",
        [input.authenticatedReviewerId],
      );
      if (reviewer.rowCount !== 1) throw new Error("Forbidden: driver review permission is required.");

      const applicationResult = await client.query<{ user_id: string; status: string }>(
        "SELECT user_id::text, status::text FROM driver_applications WHERE id = $1 FOR UPDATE",
        [input.applicationId],
      );
      const application = applicationResult.rows[0];
      if (!application || application.status !== "under_review") {
        throw new Error("Only an application under review can receive a decision.");
      }

      if (input.decision === "approve") {
        const documents = await client.query<{ document_type: string; status: string }>(
          "SELECT document_type::text, status::text FROM driver_application_documents WHERE application_id = $1",
          [input.applicationId],
        );
        for (const requiredType of requiredDocumentTypes) {
          const matching = documents.rows.filter((document) => document.document_type === requiredType);
          if (matching.length === 0 || matching.some((document) => document.status !== "approved")) {
            throw new Error(`Required driver document is missing or not approved: ${requiredType}`);
          }
        }

        const vehicle = await client.query(
          "SELECT 1 FROM vehicles WHERE driver_user_id = $1 AND approval_status = 'approved' AND is_active = true LIMIT 1",
          [application.user_id],
        );
        if (vehicle.rowCount !== 1) {
          throw new Error("At least one approved active commercial vehicle is required.");
        }
      }

      const nextStatus = input.decision === "approve" ? "approved" : "rejected";
      await client.query(
        "UPDATE driver_applications SET status = $2, reviewed_at = $3, reviewed_by = $4, review_note = $5, updated_at = $3 WHERE id = $1",
        [input.applicationId, nextStatus, input.now, input.authenticatedReviewerId, note ?? null],
      );
      await client.query(
        "INSERT INTO driver_review_actions (application_id, reviewer_user_id, decision, note, occurred_at) VALUES ($1, $2, $3, $4, $5)",
        [input.applicationId, input.authenticatedReviewerId, nextStatus, note ?? null, input.now],
      );
      await client.query(
        "INSERT INTO driver_application_events (application_id, actor_user_id, previous_status, next_status, note, occurred_at) VALUES ($1, $2, 'under_review', $3, $4, $5)",
        [input.applicationId, input.authenticatedReviewerId, nextStatus, note ?? null, input.now],
      );
      await client.query(
        "INSERT INTO audit_events (actor_user_id, event_type, entity_type, entity_id, event_data, occurred_at) VALUES ($1, $2, 'driver_application', $3, jsonb_build_object('driverId', $4::text, 'decision', $5::text), $6)",
        [input.authenticatedReviewerId, `driver.application.${nextStatus}`, input.applicationId, application.user_id, nextStatus, input.now],
      );
      await client.query("COMMIT");
      return { applicationId: input.applicationId, status: nextStatus, reviewedAt: input.now };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async reviewDocument(input: {
    documentId: string;
    authenticatedReviewerId: string;
    decision: "approve" | "reject";
    rejectionReason?: string;
    now: Date;
  }): Promise<void> {
    const reason = input.rejectionReason?.trim();
    if (!input.documentId.trim() || !input.authenticatedReviewerId.trim() ||
      !Number.isFinite(input.now.getTime()) ||
      (input.decision === "reject" && (!reason || reason.length > 500))) {
      throw new TypeError("Document review command is invalid.");
    }
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const reviewer = await client.query(
        "SELECT 1 FROM user_roles WHERE user_id = $1 AND role IN ('operations', 'system_admin') LIMIT 1",
        [input.authenticatedReviewerId],
      );
      if (reviewer.rowCount !== 1) throw new Error("Forbidden: document review permission is required.");
      const document = await client.query<{ application_id: string; status: string }>(
        "SELECT d.application_id::text, d.status::text FROM driver_application_documents d JOIN driver_applications a ON a.id = d.application_id WHERE d.id = $1 AND a.status = 'under_review' FOR UPDATE OF d, a",
        [input.documentId],
      );
      const row = document.rows[0];
      if (!row || row.status !== "pending") throw new Error("Only a pending document on an application under review can be decided.");
      const nextStatus = input.decision === "approve" ? "approved" : "rejected";
      await client.query(
        "UPDATE driver_application_documents SET status = $2, reviewed_by = $3, reviewed_at = $4, rejection_reason = $5 WHERE id = $1",
        [input.documentId, nextStatus, input.authenticatedReviewerId, input.now, reason ?? null],
      );
      await client.query(
        "INSERT INTO driver_application_events (application_id, actor_user_id, previous_status, next_status, note, occurred_at) VALUES ($1, $2, 'under_review', 'under_review', $3, $4)",
        [row.application_id, input.authenticatedReviewerId, `document.${nextStatus}: ${reason ?? input.documentId}`, input.now],
      );
      await client.query(
        "INSERT INTO audit_events (actor_user_id, event_type, entity_type, entity_id, event_data, occurred_at) VALUES ($1, $2, 'driver_document', $3, jsonb_build_object('applicationId', $4::text), $5)",
        [input.authenticatedReviewerId, `driver.document.${nextStatus}`, input.documentId, row.application_id, input.now],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async reviewVehicle(input: {
    vehicleId: string;
    authenticatedReviewerId: string;
    decision: "approve" | "reject";
    note?: string;
    now: Date;
  }): Promise<void> {
    const note = input.note?.trim();
    if (!input.vehicleId.trim() || !input.authenticatedReviewerId.trim() ||
      !Number.isFinite(input.now.getTime()) ||
      (input.decision === "reject" && (!note || note.length > 1000))) {
      throw new TypeError("Vehicle review command is invalid.");
    }
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const reviewer = await client.query(
        "SELECT 1 FROM user_roles WHERE user_id = $1 AND role IN ('operations', 'system_admin') LIMIT 1",
        [input.authenticatedReviewerId],
      );
      if (reviewer.rowCount !== 1) throw new Error("Forbidden: vehicle review permission is required.");
      const vehicle = await client.query<{ driver_user_id: string }>(
        "SELECT driver_user_id::text FROM vehicles WHERE id = $1 FOR UPDATE",
        [input.vehicleId],
      );
      const row = vehicle.rows[0];
      if (!row) throw new Error("Vehicle was not found.");
      if (input.decision === "reject") {
        const activeRide = await client.query(
          "SELECT 1 FROM rides WHERE vehicle_id = $1 AND status IN ('accepted', 'driver_arrived', 'in_progress') LIMIT 1",
          [input.vehicleId],
        );
        if (activeRide.rowCount) throw new Error("An active ride must finish before the vehicle can be rejected.");
      }
      const nextStatus = input.decision === "approve" ? "approved" : "rejected";
      await client.query(
        "UPDATE vehicles v SET approval_status = $2, reviewed_by = $3, reviewed_at = $4, review_note = $5, is_active = CASE WHEN $2 = 'rejected' THEN false WHEN NOT EXISTS (SELECT 1 FROM vehicles other WHERE other.driver_user_id = v.driver_user_id AND other.is_active = true AND other.approval_status = 'approved' AND other.id <> v.id) THEN true ELSE v.is_active END WHERE v.id = $1",
        [input.vehicleId, nextStatus, input.authenticatedReviewerId, input.now, note ?? null],
      );
      await client.query(
        "INSERT INTO audit_events (actor_user_id, event_type, entity_type, entity_id, event_data, occurred_at) VALUES ($1, $2, 'vehicle', $3, jsonb_build_object('driverId', $4::text, 'decision', $5::text), $6)",
        [input.authenticatedReviewerId, `vehicle.${nextStatus}`, input.vehicleId, row.driver_user_id, nextStatus, input.now],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}
