import 'package:flutter_test/flutter_test.dart';
import 'package:tag_taksi/domain/ride.dart';

void main() {
  group('RideRecord', () {
    test('follows the expected ride lifecycle', () {
      const ride = RideRecord(id: 'ride-1', status: RideStatus.requested);
      final completed = ride
          .transitionTo(RideStatus.accepted)
          .transitionTo(RideStatus.driverArrived)
          .transitionTo(RideStatus.inProgress)
          .completeWithMeterFare(
            MeterFareSnapshot(
              amountMinor: 18500,
              currency: 'TRY',
              deviceId: 'approved-device-001',
              capturedAt: DateTime.utc(2026, 12, 17),
              isVerifiedDevice: true,
            ),
          );

      expect(completed.status, RideStatus.completed);
      expect(completed.finalMeterFare?.amountMinor, 18500);
    });

    test('rejects invalid transitions', () {
      const ride = RideRecord(id: 'ride-2', status: RideStatus.requested);
      expect(
        () => ride.transitionTo(RideStatus.completed),
        throwsA(isA<StateError>()),
      );
    });

    test('rejects unverified meter readings', () {
      const ride = RideRecord(id: 'ride-3', status: RideStatus.inProgress);
      expect(
        () => ride.completeWithMeterFare(
          MeterFareSnapshot(
            amountMinor: 10000,
            currency: 'TRY',
            deviceId: 'unknown-device',
            capturedAt: DateTime.utc(2026, 12, 17),
            isVerifiedDevice: false,
          ),
        ),
        throwsA(isA<ArgumentError>()),
      );
    });
  });
}
