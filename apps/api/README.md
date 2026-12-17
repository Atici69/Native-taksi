# TAG Taksi API

Independent backend starter for the TAG Taksi platform.

## Requirements

- Node.js 22+
- PostgreSQL with PostGIS for upcoming location features

## Local development

```sh
npm install
cp .env.example .env
npm run dev
```

Set `DATABASE_URL` to a PostgreSQL connection string in the process environment. Do not commit real credentials.

## Endpoints

- `GET /health/live`: process liveness; does not depend on the database.
- `GET /health/ready`: readiness; returns HTTP 503 until a database pool is configured and reachable.

## Current scope

This is an API foundation only. Authentication, user/driver approval, dispatch, trip persistence, wallet/ledger, and meter-device integrations are not implemented yet. No endpoint accepts a user-supplied fare or simulates a certified taximeter. Production deployment is blocked until database migrations, authentication, authorization, observability, and security tests are implemented.
## Phone authentication

When a PostgreSQL database is configured, the server registers:

- `POST /v1/auth/otp/request`
- `POST /v1/auth/otp/verify`
- `POST /v1/auth/refresh`

OTP challenges expire after five minutes and allow at most five verification attempts. Request and verification attempts are rate-limited by phone and client IP. OTP values are stored as HMAC digests and are never returned by the API.

### SMS relay configuration

Set all three values before enabling SMS delivery:

- `OTP_HMAC_SECRET`: at least 32 random characters; keep it stable across restarts.
- `SMS_OTP_ENDPOINT`: HTTPS endpoint of the organization's SMS relay.
- `SMS_OTP_API_KEY`: relay credential; never commit it.

Optional: `SMS_OTP_SENDER`.

The relay receives a JSON POST body containing `recipientPhoneE164`, `code`, `expiresInSeconds`, `language`, and optional `senderId`. It must return a 2xx status when the SMS has been accepted. The API sends a Bearer token in the Authorization header and applies a five-second timeout.

If the SMS relay is not configured, the OTP endpoints remain registered but OTP requests fail closed with HTTP 503. No test code or fixed OTP is exposed in production.

## Current integration boundaries

The backend has PostgreSQL-backed authentication, dispatch, ride lifecycle, wallet ledger, notification inbox, messaging, tariff and service-fee modules. Production activation still requires valid secrets, an approved SMS relay, database migrations, an approved taximeter verifier, payment provider/settlement adapters, operational monitoring and device-level acceptance tests. No endpoint accepts a user-supplied fare or simulates a certified taximeter.
