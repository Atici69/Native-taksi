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