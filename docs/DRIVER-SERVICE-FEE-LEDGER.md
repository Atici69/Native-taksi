# Driver service fee and wallet settlement

## Business rule

- The driver service fee is calculated separately from the passenger's taximeter fare.
- Initial rate: 10% of the verified meter fare (1,000 basis points).
- VAT is configured separately by a system administrator.
- The feature is disabled by default until legal, accounting and operational approval is complete.
- The rate and VAT configuration are captured when the ride starts. Later administrator changes do not alter an in-progress ride.

## Completion and accounting

Only a verified, authorized taximeter/taxi financial device completion can trigger settlement.

For a completed ride:
1. Calculate the service fee base from the verified meter fare using integer kuruş and half-up basis-point rounding.
2. Calculate VAT separately on the service fee base.
3. Insert an immutable `ride_driver_service_fee_snapshots` record.
4. Post one balanced wallet journal in the same PostgreSQL transaction:
   - Debit the driver's `driver_available` wallet by base + VAT.
   - Credit the platform driver-service-fee revenue account by the base amount.
   - Credit the platform VAT-payable clearing account by the VAT amount.
5. Record an audit event.

The idempotency key is `driver-service-fee:{rideId}`; the external reference is `ride:{rideId}:driver-service-fee`. A replay cannot create a second charge. Wallet journals and entries are append-only; corrections must use compensating entries.

A completed ride is not blocked if the driver's resulting wallet balance becomes negative. The dispatch eligibility policy requires a positive balance for the driver's next ride, so the driver must top up before accepting another trip.

## Separate financial lines

- Taximeter fare remains the authoritative passenger ride fare.
- Driver service fee is a separate wallet ledger settlement.
- Passenger platform service fee is a separate configurable amount + VAT and is not included in the driver service fee base.
- No card charge, passenger collection, driver payout or external payment processing is implemented by this module.

## Production gates

- Configure and verify an authorized taximeter/taxi financial device provider before enabling ride completion.
- Confirm the contractual fee base, VAT rate, invoice/accounting treatment and driver disclosure with legal/accounting.
- Configure the VAT rate and enable the setting only after approval.
- Verify a real driver wallet account exists before allowing a driver to accept rides.
- Run clean PostgreSQL/PostGIS migrations and financial reconciliation tests before production.
