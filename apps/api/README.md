# TAG Taksi API

Independent backend for the TAG Taksi native application.

## Requirements

- Node.js 22+
- PostgreSQL 16+
- PostGIS for nearby-driver dispatch and location queries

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

## Wallet account foundation

Wallet accounts use integer kuruş and an append-only, double-entry ledger. The account types are:

- `passenger_available`: passenger TAG Wallet balance.
- `driver_available`: driver operating balance; a positive balance is required before accepting a ride.
- `dealer_clearing`: dealer balance used for authorized dealer-to-driver top-ups.
- `platform_clearing` and `platform_revenue`: platform settlement accounts.

Passenger, approved driver, and dealer accounts can provision only their own eligible wallet accounts. The passenger wallet account is separate from the driver's operating wallet and from the taximeter fare.

The passenger wallet account foundation does **not** mean that top-up, card charging, refunds, or payment settlement are active. Those flows require a selected licensed payment/e-money provider, merchant credentials, reconciliation, and reviewed legal/tax treatment. Dealer top-ups are limited to the dealer's pre-funded clearing balance. Do not treat a cash ride as a wallet credit.

## Product and safety boundaries

- The application must not negotiate taxi fares, calculate the official final meter fare, or accept a client-supplied final fare.
- The final ride amount must come from a verified authorized taximeter / taxi financial device integration.
- A passing CI run validates typecheck, build, and automated tests; it does not establish production readiness, payment settlement, provider delivery, or real-device behavior.
- Apply migrations in order to a dedicated PostgreSQL/PostGIS database. Review and test them before any deployment.
