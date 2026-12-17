# Passenger service fee backend implementation notes

This document describes the current backend implementation boundary. It is not a payment settlement or legal approval.

## Implemented

- PostgreSQL migration `0002_passenger_service_fee.sql` creates a singleton settings row and a per-ride immutable snapshot table.
- The setting is inserted disabled, with a 2,000 kuruş base amount and an unconfigured VAT rate. It cannot be enabled until a positive VAT rate is supplied.
- `GET /v1/admin/passenger-service-fee` and `PATCH /v1/admin/passenger-service-fee` are restricted to `system_admin`.
- Updates lock the singleton settings row, increment the configuration version, and write an audit event with actor, time, values and reason.
- All monetary arithmetic uses integer kuruş and BigInt for VAT rounding.
- On verified meter completion, the fee snapshot is written using the same PostgreSQL transaction as ride completion. The settings row is read with `FOR SHARE`; this prevents a concurrent settings update from changing the configuration mid-snapshot.
- A zero-value disabled snapshot is retained internally for completed rides while no passenger fee line is exposed.
- Ride detail returns the fee breakdown separately from the verified meter fare. Disabled snapshots are returned as `null`.
- Duplicate snapshot attempts return the original snapshot; they do not rewrite it.

## Not implemented / not enabled

- No card, cash or TAG Cüzdan collection adapter is included.
- No ledger debit, payment intent, settlement, refund or reconciliation is performed by this module.
- No passenger payment screen is connected to this breakdown yet.
- The production server does not configure an approved taximeter verifier. Ride completion remains fail-closed until a real provider verifier is configured; the snapshot hook is available on `PostgresMeterEvidenceRepository` for that configuration.
- The feature remains disabled after migration. An authorized administrator must explicitly enable it after configuring the approved VAT rate and completing legal/accounting review.

## API data shape

A completed ride detail may contain:

- `passengerServiceFee.baseMinor`
- `passengerServiceFee.vatRateBps`
- `passengerServiceFee.vatMinor`
- `passengerServiceFee.totalMinor`
- `passengerServiceFee.currency`

The verified meter fare remains a separate `meterFareMinor` field. The passenger service fee must never be folded into the meter fare.
