enum RideStatus {
  requested,
  accepted,
  driverArrived,
  inProgress,
  completed,
  cancelled,
}

class MeterFareSnapshot {
  const MeterFareSnapshot({
    required this.amountMinor,
    required this.currency,
    required this.deviceId,
    required this.capturedAt,
    required this.isVerifiedDevice,
  });

  /// Amount in the currency's minor unit (for TRY, kuruş).
  final int amountMinor;
  final String currency;
  final String deviceId;
  final DateTime capturedAt;

  /// This is a client-side validation hint only. The backend must independently
  /// verify the device identity and signed reading before accepting a fare.
  final bool isVerifiedDevice;

  bool get isUsable =>
      amountMinor > 0 &&
      currency == 'TRY' &&
      deviceId.trim().isNotEmpty &&
      isVerifiedDevice;
}

class RideRecord {
  const RideRecord({
    required this.id,
    required this.status,
    this.finalMeterFare,
  });

  final String id;
  final RideStatus status;
  final MeterFareSnapshot? finalMeterFare;

  RideRecord transitionTo(RideStatus next) {
    const allowed = <RideStatus, Set<RideStatus>>{
      RideStatus.requested: {RideStatus.accepted, RideStatus.cancelled},
      RideStatus.accepted: {RideStatus.driverArrived, RideStatus.cancelled},
      RideStatus.driverArrived: {RideStatus.inProgress, RideStatus.cancelled},
      // Completion is deliberately excluded: it requires a meter snapshot.
      RideStatus.inProgress: {},
      RideStatus.completed: {},
      RideStatus.cancelled: {},
    };

    if (!(allowed[status]?.contains(next) ?? false)) {
      throw StateError('Invalid ride transition: $status -> $next');
    }
    return RideRecord(id: id, status: next, finalMeterFare: finalMeterFare);
  }

  RideRecord completeWithMeterFare(MeterFareSnapshot fare) {
    if (status != RideStatus.inProgress) {
      throw StateError('Only an in-progress ride can be completed.');
    }
    if (!fare.isUsable) {
      throw ArgumentError('A verified taximeter/device reading is required.');
    }
    return RideRecord(
      id: id,
      status: RideStatus.completed,
      finalMeterFare: fare,
    );
  }
}
