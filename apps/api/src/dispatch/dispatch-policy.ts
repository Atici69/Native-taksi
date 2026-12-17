export interface Coordinates {
  latitude: number;
  longitude: number;
}

export interface DispatchCandidate {
  driverId: string;
  location: Coordinates;
  locationUpdatedAt: Date;
  isOnline: boolean;
  driverApproved: boolean;
  vehicleApproved: boolean;
  walletBalanceMinor: number;
}

export interface DispatchPolicy {
  now: Date;
  maxLocationAgeSeconds: number;
  maxDistanceMeters: number;
}

export interface RankedCandidate {
  driverId: string;
  distanceMeters: number;
}

const EARTH_RADIUS_METERS = 6_371_000;

function validCoordinates(point: Coordinates): boolean {
  return Number.isFinite(point.latitude) &&
    Number.isFinite(point.longitude) &&
    point.latitude >= -90 && point.latitude <= 90 &&
    point.longitude >= -180 && point.longitude <= 180;
}

export function distanceMeters(a: Coordinates, b: Coordinates): number {
  if (!validCoordinates(a) || !validCoordinates(b)) {
    throw new RangeError("Coordinates are outside valid latitude/longitude bounds.");
  }
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const lat1 = radians(a.latitude);
  const lat2 = radians(b.latitude);
  const deltaLat = lat2 - lat1;
  const deltaLon = radians(b.longitude - a.longitude);
  const h = Math.sin(deltaLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLon / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(Math.min(1, h)));
}

export function rankEligibleDrivers(
  pickup: Coordinates,
  candidates: readonly DispatchCandidate[],
  policy: DispatchPolicy,
): RankedCandidate[] {
  if (!validCoordinates(pickup)) throw new RangeError("Pickup coordinates are invalid.");
  if (!Number.isFinite(policy.maxDistanceMeters) || policy.maxDistanceMeters <= 0) {
    throw new RangeError("Maximum dispatch distance must be positive.");
  }
  if (!Number.isFinite(policy.maxLocationAgeSeconds) || policy.maxLocationAgeSeconds <= 0) {
    throw new RangeError("Maximum location age must be positive.");
  }

  const nowMs = policy.now.getTime();
  if (!Number.isFinite(nowMs)) throw new RangeError("Dispatch clock is invalid.");

  return candidates.flatMap((candidate) => {
    if (!candidate.driverId.trim() ||
      !candidate.isOnline ||
      !candidate.driverApproved ||
      !candidate.vehicleApproved ||
      !Number.isSafeInteger(candidate.walletBalanceMinor) ||
      candidate.walletBalanceMinor <= 0 ||
      !validCoordinates(candidate.location)) return [];

    const updatedAtMs = candidate.locationUpdatedAt.getTime();
    const ageSeconds = (nowMs - updatedAtMs) / 1000;
    if (!Number.isFinite(updatedAtMs) || ageSeconds < 0 ||
      ageSeconds > policy.maxLocationAgeSeconds) return [];

    const distance = distanceMeters(pickup, candidate.location);
    if (distance > policy.maxDistanceMeters) return [];
    return [{ driverId: candidate.driverId, distanceMeters: Math.round(distance) }];
  }).sort((a, b) =>
    a.distanceMeters - b.distanceMeters || a.driverId.localeCompare(b.driverId)
  );
}
