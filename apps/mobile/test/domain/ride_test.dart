import 'package:flutter_test/flutter_test.dart';
import 'package:tag_taksi/domain/ride.dart';

void main() {
  final startedAt = DateTime.utc(2026, 12, 17);

  MeterFareSnapshot validFare() => MeterFareSnapshot(
        amountMinor: 12500,
        currency: 'TRY',
        deviceId: 'approved-device-01',
        capturedAt: startedAt,
        isVerifiedDevice: true,
      );

  test('ride follows the allowed dispatch lifecycle', () {
    final completed = const RideRecord(id: 'ride-1', status: RideStatus.requested)
        .transitionTo(RideStatus.accepted)
        .transitionTo(RideStatus.driverArrived)
        .transitionTo(RideStatus.inProgress)
        .completeWithMeterFare(validFare());

    expect(completed.status, RideStatus.completed);
    expect(completed.finalMeterFare?.amountMinor, 12500);
  });

  test('ride cannot be completed through a plain status transition', () {
    const ride = RideRecord(id: 'ride-2', status: RideStatus.inProgress);

    expect(
      () => ride.transitionTo(RideStatus.completed),
      throwsA(isA<StateError>()),
    );
  });

  test('ride cannot complete with an unverified meter reading', () {
    final ride = RideRecord(id: 'ride-3', status: RideStatus.inProgress);
    // DateTime is a runtime value, so this const-capable constructor cannot
    // be invoked with const in this test.
    // ignore: prefer_const_constructors
    final invalidFare = MeterFareSnapshot(
      amountMinor: 12500,
      currency: 'TRY',
      deviceId: 'device-01',
      capturedAt: startedAt,
      isVerifiedDevice: false,
    );

    expect(
      () => ride.completeWithMeterFare(invalidFare),
      throwsA(isA<ArgumentError>()),
    );
  });

  test('zero or negative meter amounts are rejected', () {
    for (final amount in [0, -1]) {
      final fare = MeterFareSnapshot(
        amountMinor: amount,
        currency: 'TRY',
        deviceId: 'approved-device-01',
        capturedAt: startedAt,
        isVerifiedDevice: true,
      );
      expect(fare.isUsable, isFalse);
    }
  });

  test('completed and cancelled rides are terminal', () {
    final completed = const RideRecord(id: 'ride-4', status: RideStatus.inProgress)
        .completeWithMeterFare(validFare());
    final cancelled =
        const RideRecord(id: 'ride-5', status: RideStatus.requested)
            .transitionTo(RideStatus.cancelled);

    expect(() => completed.transitionTo(RideStatus.cancelled),
        throwsA(isA<StateError>()));
    expect(() => cancelled.transitionTo(RideStatus.accepted),
        throwsA(isA<StateError>()));
  });
}
