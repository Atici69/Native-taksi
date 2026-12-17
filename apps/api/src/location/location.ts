export interface DriverLocationUpdate {
  driverId: string;
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  recordedAt: Date;
  consentGranted: boolean;
  driverOnline: boolean;
}

export interface LocationPolicy {
  now: Date;
  maxAccuracyMeters: number;
  maxFutureSkewSeconds: number;
  maxAgeSeconds: number;
}

export function validateDriverLocation(
  update: DriverLocationUpdate,
  policy: LocationPolicy,
): void {
  if (!update.driverId.trim()) throw new TypeError("Driver identity is required.");
  if (!update.consentGranted) throw new Error("Location sharing consent is required.");
  if (!update.driverOnline) throw new Error("Offline drivers must not publish live location.");
  if (!Number.isFinite(update.latitude) || update.latitude < -90 || update.latitude > 90 ||
    !Number.isFinite(update.longitude) || update.longitude < -180 || update.longitude > 180) {
    throw new RangeError("Latitude or longitude is outside valid bounds.");
  }
  if (!Number.isFinite(update.accuracyMeters) || update.accuracyMeters < 0 ||
    update.accuracyMeters > policy.maxAccuracyMeters) {
    throw new RangeError("Location accuracy is outside the accepted range.");
  }
  const nowMs = policy.now.getTime();
  const recordedMs = update.recordedAt.getTime();
  if (!Number.isFinite(nowMs) || !Number.isFinite(recordedMs)) {
    throw new RangeError("Location timestamps must be valid.");
  }
  const ageSeconds = (nowMs - recordedMs) / 1000;
  if (ageSeconds < -policy.maxFutureSkewSeconds || ageSeconds > policy.maxAgeSeconds) {
    throw new RangeError("Location update is outside the accepted time window.");
  }
}

export function shouldExposeDriverLocation(input: {
  driverApproved: boolean;
  vehicleApproved: boolean;
  driverOnline: boolean;
  activeLocationExists: boolean;
  locationAgeSeconds: number;
  maxAgeSeconds: number;
}): boolean {
  return input.driverApproved &&
    input.vehicleApproved &&
    input.driverOnline &&
    input.activeLocationExists &&
    Number.isFinite(input.locationAgeSeconds) &&
    input.locationAgeSeconds >= 0 &&
    input.locationAgeSeconds <= input.maxAgeSeconds;
}
