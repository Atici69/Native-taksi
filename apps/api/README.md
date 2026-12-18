# TAG Taksi API

Independent backend for the TAG Taksi native application.

## Requirements

- Node.js 22+
- PostgreSQL (PostGIS for nearby-driver dispatch and location queries)

## Local development

```sh
npm install
cp .env.example .env
npm run dev
```

Set `DATABASE_URL` to a PostgreSQL connection string in the process environment. Never commit real credentials.

## Health endpoints

- `GET /health/live`: process liveness; does not depend on the database.
- `GET /health/ready`: readiness; returns HTTP 503 until a database pool is configured and reachable.

## Phone OTP authentication

The API server registers the following routes only when all server-side OTP/SMS settings are configured:

- `POST /v1/auth/otp/request`: creates a five-minute, one-time challenge and requests SMS delivery.
- `POST /v1/auth/otp/verify`: verifies the six-digit code and issues opaque access/refresh tokens.
- `POST /v1/auth/refresh`: rotates the refresh token and revokes the previous access token in the session family.

Required server environment:

- `OTP_HMAC_SECRET`: at least 32 characters; used to HMAC OTP challenges and rate-limit subjects.
- `SMS_GATEWAY_URL`: HTTPS endpoint implementing the provider-neutral JSON contract.
- `SMS_GATEWAY_TOKEN`: bearer credential for the SMS gateway.

All three values must be supplied together. Production startup rejects a partial or missing OTP/SMS configuration. Keep them in the hosting provider's secret manager, never in Flutter Dart defines, source control, or mobile binaries.

The SMS gateway receives `recipientPhoneE164`, `code`, `expiresInSeconds`, and `language` as JSON. The adapter enforces HTTPS, a bearer token, and a 10-second request timeout. No real SMS provider account is provisioned by this repository.

OTP challenges and request/verification counters are stored in PostgreSQL. Phone and IP rate limits are enforced server-side. Expired challenges and rate-limit buckets older than a 24-hour grace period are removed by an hourly server cleanup worker. OTP values and raw session tokens are not stored in plaintext.

## Current implementation boundaries

- This branch wires the OTP service and provider-neutral SMS adapter into the API server; actual SMS delivery still depends on an operator-configured gateway.
- Protected API routes use server-validated bearer sessions and database-backed roles. Client-supplied user IDs are not authorization evidence.
- Dispatch, wallet, ride lifecycle, notifications, messaging, and driver onboarding modules are developed in separate feature branches and require integrated PostgreSQL/PostGIS and device testing before production use.
- The certified taximeter / taxi financial device integration is not supplied here. The application must not calculate, simulate, or accept a client-supplied final meter fare.
- A passing CI run validates typecheck, build, and automated tests; it does not establish production readiness, provider delivery, financial settlement, or real-device behavior.

## Security and operations

- Do not log OTP codes, bearer tokens, SMS credentials, or payment secrets.
- Use HTTPS at the public API boundary.
- Configure reverse-proxy trust only for explicitly controlled proxy addresses; do not trust arbitrary forwarded IP headers for rate limiting.
- Apply database migrations in order and test them against a clean PostgreSQL/PostGIS database before any deployment.
- Production deployment remains blocked until secrets, database migration, access controls, observability, provider integrations, and real-device acceptance tests are reviewed.
