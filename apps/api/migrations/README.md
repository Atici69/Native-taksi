# Database migrations

PostgreSQL 16+ with PostGIS is required. Apply numbered SQL migrations in order to a dedicated TAG Taksi database.

The first migration establishes accounts, role grants, driver applications, vehicles, rides, geospatial pickup indexing, and audit events. Passwords are represented only by a password-hash field; the authentication service must use a modern password-hashing algorithm and never store plaintext credentials.

A ride cannot be marked completed unless the database row contains a positive TRY meter amount, a device ID, a transaction reference, a capture timestamp, and a verified device signature. This is a consistency guard, not a substitute for server-side verification against an authorized taximeter/taxi financial device provider.

The schema is a foundation, not a complete production data model. Before production, add transactional state-transition services, strict row-level authorization, migration tooling, retention policies, encryption/key management for sensitive documents, and reviewed backup/restore procedures.