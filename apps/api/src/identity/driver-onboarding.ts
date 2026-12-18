import type { Pool } from "pg";
import type { PrivateDocumentStorageProvider, PrivateDocumentUploadIntent } from "./private-document-storage.js";

export type DriverDocumentType =
  | "identity"
  | "driving_license"
  | "vehicle_registration"
  | "commercial_taxi_authorization"
  | "ibb_working_license_qr"
  | "driver_card"
  | "criminal_record"
  | "src_certificate"
  | "psychotechnical_certificate"
  | "other";

const requiredDocumentTypes: readonly DriverDocumentType[] = [
  "identity",
  "driving_license",
  "vehicle_registration",
  "ibb_working_license_qr",
];
const allowedContentTypes = new Set(["application/pdf", "image/jpeg", "image/png"]);
const maximumDocumentBytes = 10 * 1024 * 1024;

function isSafePrivateObjectKey(objectKey: string, ownerUserId: string): boolean {
  const segments = objectKey.split("/");
  return segments.length >= 4 &&
    segments[0] === "drivers" &&
    segments[1] === ownerUserId &&
    segments.slice(2).every((segment) =>
      segment.length > 0 &&
      segment !== "." &&
      segment !== ".." &&
      /^[A-Za-z0-9._-]{1,128}$/.test(segment),
    );
}

export interface DriverVehicleInput {
  plateNumber: string;
  make: string;
  model: string;
  modelYear?: number;
}

export class PostgresDriverOnboardingRepository {
  constructor(private readonly pool: Pool) {}

  async createOrGetApplication(authenticatedDriverId: string, now: Date): Promise<{
    applicationId: string;
    status: string;
  }> {
    if (!authenticatedDriverId.trim() || !Number.isFinite(now.getTime())) {
      throw new TypeError("Driver application command is invalid.");
    }
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const user = await client.query(
        "SELECT 1 FROM app_users WHERE id = $1 AND is_active = true",
        [authenticatedDriverId],
      );
      if (user.rowCount !== 1) throw new Error("Active user account is required.");
      const existing = await client.query<{ id: string; status: string }>(
        "SELECT id::text, status::text FROM driver_applications WHERE user_id = $1 FOR UPDATE",
        [authenticatedDriverId],
      );
      let application = existing.rows[0];
      if (!application) {
        const inserted = await client.query<{ id: string; status: string }>(
          "INSERT INTO driver_applications (user_id, status, created_at, updated_at) VALUES ($1, 'draft', $2, $2) RETURNING id::text, status::text",
          [authenticatedDriverId, now],
        );
        application = inserted.rows[0];
      } else if (application.status === "rejected") {
        await client.query(
          "UPDATE driver_applications SET status = 'draft', submitted_at = NULL, reviewed_at = NULL, reviewed_by = NULL, review_note = NULL, updated_at = $2 WHERE id = $1",
          [application.id, now],
        );
        await client.query(
          "INSERT INTO driver_application_events (application_id, actor_user_id, previous_status, next_status, note, occurred_at) VALUES ($1, $2, 'rejected', 'draft', 'Applicant restarted the application', $3)",
          [application.id, authenticatedDriverId, now],
        );
        application = { ...application, status: "draft" };
      }
      await client.query(
        "INSERT INTO user_roles (user_id, role) VALUES ($1, 'driver') ON CONFLICT (user_id, role) DO NOTHING",
        [authenticatedDriverId],
      );
      if (!application) throw new Error("Driver application could not be created.");
      await client.query("COMMIT");
      return { applicationId: application.id, status: application.status };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async setDriverCardNumber(
    authenticatedDriverId: string,
    cardNumber: string,
    now: Date,
  ): Promise<void> {
    const normalized = cardNumber.trim().toUpperCase().replace(/\\s+/g, "");
    if (!authenticatedDriverId.trim() || !/^[A-Z0-9-]{4,40}$/.test(normalized) ||
      !Number.isFinite(now.getTime())) {
      throw new TypeError("Driver card number is invalid.");
    }
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const application = await client.query<{ id: string }>(
        "SELECT id::text FROM driver_applications WHERE user_id = $1 AND status = 'draft' FOR UPDATE",
        [authenticatedDriverId],
      );
      const applicationId = application.rows[0]?.id;
      if (!applicationId) throw new Error("Driver card number can only be changed on a draft application.");
      await client.query(
        "UPDATE driver_applications SET driver_card_number = $2, updated_at = $3 WHERE id = $1",
        [applicationId, normalized, now],
      );
      await client.query(
        "INSERT INTO driver_application_events (application_id, actor_user_id, previous_status, next_status, note, occurred_at) VALUES ($1, $2, 'draft', 'draft', 'Driver card number updated', $3)",
        [applicationId, authenticatedDriverId, now],
      );
      await client.query(
        "INSERT INTO audit_events (actor_user_id, event_type, entity_type, entity_id, event_data, occurred_at) VALUES ($1, 'driver.card_number_updated', 'driver_application', $2, '{}'::jsonb, $3)",
        [authenticatedDriverId, applicationId, now],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async createVehicle(
    authenticatedDriverId: string,
    input: DriverVehicleInput,
    now: Date,
  ): Promise<string> {
    const plateNumber = input.plateNumber.trim().toUpperCase().replace(/\s+/g, "");
    const make = input.make.trim();
    const model = input.model.trim();
    if (!authenticatedDriverId.trim() || !/^[A-Z0-9-]{5,16}$/.test(plateNumber) ||
      !make || make.length > 80 || !model || model.length > 80 ||
      !Number.isFinite(now.getTime()) ||
      (input.modelYear !== undefined && (!Number.isInteger(input.modelYear) || input.modelYear < 1980 || input.modelYear > 2100))) {
      throw new TypeError("Vehicle registration is invalid.");
    }
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const application = await client.query(
        "SELECT id FROM driver_applications WHERE user_id = $1 AND status IN ('draft', 'rejected') FOR UPDATE",
        [authenticatedDriverId],
      );
      if (application.rowCount !== 1) throw new Error("Vehicle can only be added while the driver application is editable.");
      const result = await client.query<{ id: string }>(
        "INSERT INTO vehicles (driver_user_id, plate_number, make, model, model_year, is_active) VALUES ($1, $2, $3, $4, $5, false) RETURNING id::text",
        [authenticatedDriverId, plateNumber, make, model, input.modelYear ?? null],
      );
      const vehicleId = result.rows[0]?.id;
      if (!vehicleId) throw new Error("Vehicle could not be registered.");
      await client.query(
        "INSERT INTO audit_events (actor_user_id, event_type, entity_type, entity_id, event_data, occurred_at) VALUES ($1, 'driver.vehicle_registered', 'vehicle', $2, jsonb_build_object('plateNumber', $3::text), $4)",
        [authenticatedDriverId, vehicleId, plateNumber, now],
      );
      await client.query("COMMIT");
      return vehicleId;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async createDocumentUploadIntent(input: {
    authenticatedDriverId: string;
    documentType: DriverDocumentType;
    contentType: string;
    sizeBytes: number;
    now: Date;
    storage: PrivateDocumentStorageProvider;
  }): Promise<PrivateDocumentUploadIntent> {
    if (!input.authenticatedDriverId.trim() ||
      !allowedContentTypes.has(input.contentType) ||
      !Number.isInteger(input.sizeBytes) || input.sizeBytes < 1 ||
      input.sizeBytes > maximumDocumentBytes || !Number.isFinite(input.now.getTime())) {
      throw new TypeError("Document upload request is invalid.");
    }
    const application = await this.pool.query<{ id: string }>(
      "SELECT id::text FROM driver_applications WHERE user_id = $1 AND status = 'draft'",
      [input.authenticatedDriverId],
    );
    const applicationId = application.rows[0]?.id;
    if (!applicationId) throw new Error("Documents can only be uploaded to a draft application.");
    const intent = await input.storage.createUploadIntent({
      ownerUserId: input.authenticatedDriverId,
      documentType: input.documentType,
      contentType: input.contentType,
      sizeBytes: input.sizeBytes,
    });
    let uploadUrl: URL;
    try {
      uploadUrl = new URL(intent.uploadUrl);
    } catch {
      throw new Error("Private storage provider returned an invalid upload intent.");
    }
    if (!isSafePrivateObjectKey(intent.objectKey, input.authenticatedDriverId) ||
      uploadUrl.protocol !== "https:" || uploadUrl.username.length > 0 || uploadUrl.password.length > 0 ||
      !Number.isFinite(intent.expiresAt.getTime()) ||
      intent.expiresAt <= input.now ||
      intent.expiresAt.getTime() > input.now.getTime() + 15 * 60 * 1000) {
      throw new Error("Private storage provider returned an invalid upload intent.");
    }
    await this.pool.query(
      "INSERT INTO driver_document_upload_intents (application_id, owner_user_id, document_type, object_key, expected_content_type, maximum_size_bytes, expires_at) VALUES ($1, $2, $3, $4, $5, $6, $7)",
      [applicationId, input.authenticatedDriverId, input.documentType, intent.objectKey, input.contentType, input.sizeBytes, intent.expiresAt],
    );
    return intent;
  }

  async finalizeDocumentUpload(input: {
    authenticatedDriverId: string;
    documentType: DriverDocumentType;
    objectKey: string;
    now: Date;
    storage: PrivateDocumentStorageProvider;
  }): Promise<string> {
    if (!input.authenticatedDriverId.trim() ||
      !isSafePrivateObjectKey(input.objectKey, input.authenticatedDriverId) ||
      !Number.isFinite(input.now.getTime())) {
      throw new TypeError("Document upload finalization is invalid.");
    }
    const preflight = await this.pool.query<{
      document_type: DriverDocumentType;
      status: string;
      expires_at: Date;
    }>(
      "SELECT document_type, status::text, expires_at FROM driver_document_upload_intents WHERE owner_user_id = $1 AND object_key = $2",
      [input.authenticatedDriverId, input.objectKey],
    );
    const preflightIntent = preflight.rows[0];
    if (!preflightIntent || preflightIntent.document_type !== input.documentType ||
      !["issued", "finalized"].includes(preflightIntent.status) ||
      (preflightIntent.status === "issued" && preflightIntent.expires_at <= input.now)) {
      throw new Error("Document upload intent does not belong to this user/type or is no longer active.");
    }

    const verified = await input.storage.verifyUploadedObject({
      ownerUserId: input.authenticatedDriverId,
      objectKey: input.objectKey,
    });
    if (verified.objectKey !== input.objectKey || !/^[a-f0-9]{64}$/.test(verified.sha256) ||
      !allowedContentTypes.has(verified.contentType) ||
      !Number.isInteger(verified.sizeBytes) || verified.sizeBytes < 1 ||
      verified.sizeBytes > maximumDocumentBytes) {
      throw new Error("Private document object could not be verified.");
    }

    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const intentResult = await client.query<{
        id: string;
        application_id: string;
        document_type: DriverDocumentType;
        expected_content_type: string;
        maximum_size_bytes: number;
        expires_at: Date;
        status: string;
      }>(
        "SELECT id::text, application_id::text, document_type, expected_content_type, maximum_size_bytes, expires_at, status::text FROM driver_document_upload_intents WHERE owner_user_id = $1 AND object_key = $2 FOR UPDATE",
        [input.authenticatedDriverId, input.objectKey],
      );
      const intent = intentResult.rows[0];
      if (!intent || intent.document_type !== input.documentType) {
        throw new Error("Document upload intent does not belong to this user/type.");
      }
      if (intent.expected_content_type !== verified.contentType ||
        verified.sizeBytes > intent.maximum_size_bytes) {
        throw new Error("Document upload does not match its signed intent metadata.");
      }
      if (intent.status === "finalized") {
        const existing = await client.query<{ id: string; content_sha256: string }>(
          "SELECT id::text, content_sha256 FROM driver_application_documents WHERE storage_object_key = $1",
          [input.objectKey],
        );
        const existingDocument = existing.rows[0];
        if (!existingDocument || existingDocument.content_sha256 !== verified.sha256) {
          throw new Error("Finalized document object no longer matches its verified content hash.");
        }
        await client.query("COMMIT");
        return existingDocument.id;
      }
      if (intent.status !== "issued" || intent.expires_at <= input.now) {
        throw new Error("Document upload does not match its active signed intent.");
      }
      const application = await client.query(
        "SELECT 1 FROM driver_applications WHERE id = $1 AND user_id = $2 AND status = 'draft'",
        [intent.application_id, input.authenticatedDriverId],
      );
      if (application.rowCount !== 1) throw new Error("Documents can only be finalized for a draft application.");
      const result = await client.query<{ id: string }>(
        "INSERT INTO driver_application_documents (application_id, document_type, storage_object_key, content_sha256, uploaded_at) VALUES ($1, $2, $3, $4, $5) RETURNING id::text",
        [intent.application_id, input.documentType, verified.objectKey, verified.sha256, input.now],
      );
      const documentId = result.rows[0]?.id;
      if (!documentId) throw new Error("Document metadata could not be stored.");
      await client.query(
        "UPDATE driver_document_upload_intents SET status = 'finalized', finalized_at = $2 WHERE id = $1 AND status = 'issued'",
        [intent.id, input.now],
      );
      await client.query(
        "INSERT INTO driver_application_events (application_id, actor_user_id, previous_status, next_status, note, occurred_at) VALUES ($1, $2, 'draft', 'draft', $3, $4)",
        [intent.application_id, input.authenticatedDriverId, "Document uploaded: " + input.documentType, input.now],
      );
      await client.query("COMMIT");
      return documentId;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async submitApplication(authenticatedDriverId: string, now: Date): Promise<void> {
    if (!authenticatedDriverId.trim() || !Number.isFinite(now.getTime())) {
      throw new TypeError("Driver application submission is invalid.");
    }
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const application = await client.query<{ id: string; status: string; driver_card_number: string | null }>(
        "SELECT id::text, status::text, driver_card_number FROM driver_applications WHERE user_id = $1 FOR UPDATE",
        [authenticatedDriverId],
      );
      const row = application.rows[0];
      if (!row || row.status !== "draft") throw new Error("Only a draft application can be submitted.");
      const documents = await client.query<{ document_type: string }>(
        "SELECT DISTINCT document_type::text FROM driver_application_documents WHERE application_id = $1 AND status IN ('pending', 'approved')",
        [row.id],
      );
      const uploadedTypes = new Set(documents.rows.map((document) => document.document_type));
      const missing = requiredDocumentTypes.filter((type) => !uploadedTypes.has(type));
      if (missing.length) throw new Error("Required documents are missing: " + missing.join(", "));
      if (!row.driver_card_number && !uploadedTypes.has("driver_card")) {
        throw new Error("A driver card upload or driver card number is required.");
      }
      const vehicle = await client.query(
        "SELECT 1 FROM vehicles WHERE driver_user_id = $1 LIMIT 1",
        [authenticatedDriverId],
      );
      if (vehicle.rowCount !== 1) throw new Error("At least one commercial vehicle must be registered.");
      await client.query(
        "UPDATE driver_applications SET status = 'submitted', submitted_at = $2, updated_at = $2 WHERE id = $1",
        [row.id, now],
      );
      await client.query(
        "INSERT INTO driver_application_events (application_id, actor_user_id, previous_status, next_status, note, occurred_at) VALUES ($1, $2, 'draft', 'submitted', 'Application submitted by driver', $3)",
        [row.id, authenticatedDriverId, now],
      );
      await client.query(
        "INSERT INTO audit_events (actor_user_id, event_type, entity_type, entity_id, event_data, occurred_at) VALUES ($1, 'driver.application_submitted', 'driver_application', $2, '{}'::jsonb, $3)",
        [authenticatedDriverId, row.id, now],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async activateOwnVehicle(authenticatedDriverId: string, vehicleId: string, now: Date): Promise<void> {
    if (!authenticatedDriverId.trim() || !vehicleId.trim() || !Number.isFinite(now.getTime())) {
      throw new TypeError("Vehicle activation command is invalid.");
    }
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const vehicle = await client.query(
        "SELECT 1 FROM vehicles WHERE id = $1 AND driver_user_id = $2 AND approval_status = 'approved'",
        [vehicleId, authenticatedDriverId],
      );
      if (vehicle.rowCount !== 1) throw new Error("Only your approved vehicle can be activated.");
      await client.query("UPDATE vehicles SET is_active = false WHERE driver_user_id = $1", [authenticatedDriverId]);
      await client.query("UPDATE vehicles SET is_active = true WHERE id = $1 AND driver_user_id = $2", [vehicleId, authenticatedDriverId]);
      await client.query(
        "INSERT INTO audit_events (actor_user_id, event_type, entity_type, entity_id, event_data, occurred_at) VALUES ($1, 'driver.vehicle_activated', 'vehicle', $2, '{}'::jsonb, $3)",
        [authenticatedDriverId, vehicleId, now],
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
