# Database migrations

PostgreSQL 16+ with PostGIS is required. Run migrations against a dedicated TAG Taksi database with `npm run migrate` from `apps/api` after setting `DATABASE_URL`. The runner takes a PostgreSQL advisory lock, applies each migration in its own transaction, records SHA-256 checksums, and refuses to continue if an already-applied migration file was edited. Do not run it against a shared or production database until the migration has been reviewed and a verified backup exists.

The first migration establishes accounts, role grants, driver applications, vehicles, rides, geospatial pickup indexing, and audit events. Passwords are represented only by a password-hash field; the authentication service must use a modern password-hashing algorithm and never store plaintext credentials.

A ride cannot be marked completed unless the database row contains a positive TRY meter amount, a device ID, a transaction reference, a capture timestamp, and a verified device signature. This is a consistency guard, not a substitute for server-side verification against an authorized taximeter/taxi financial device provider.

The schema is a foundation, not a complete production data model. Before production, add transactional state-transition services, strict row-level authorization, retention policies, encryption/key management for sensitive documents, and reviewed backup/restore procedures.
Migration 0021 adds per-device FCM registration tokens. The API stores tokens per authenticated user and platform; users can revoke their own token. Tokens are secrets and must not be logged or exposed in administrative exports. Apply this migration before enabling push delivery.

Migration 0022 adds retry counters, scheduling and a lease timestamp for message translations. The translation worker claims rows with `FOR UPDATE SKIP LOCKED`, performs provider calls outside the claim transaction, and retries transient failures with bounded backoff. Rows stop being claimed after their configured attempt limit. Original message text remains authoritative and is always shown when no valid translation is available.
