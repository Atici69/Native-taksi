export type RideStatus =
  | "requested"
  | "accepted"
  | "driver_arrived"
  | "in_progress"
  | "completed"
  | "cancelled";

export interface RideRecord {
  id: string;
  status: RideStatus;
}

export interface MeterReadingEnvelope {
  deviceId: string;
  transactionReference: string;
  amountMinor: number;
  currency: "TRY";
  capturedAt: Date;
  signedPayload: string;
}

export interface MeterVerificationResult {
  verified: boolean;
  providerId: string;
  verifiedAt: Date;
}

export interface MeterEvidenceVerifier {
  verify(reading: MeterReadingEnvelope): Promise<MeterVerificationResult>;
}

const allowedTransitions: Readonly<Record<RideStatus, readonly RideStatus[]>> = {
  requested: ["accepted", "cancelled"],
  accepted: ["driver_arrived", "cancelled"],
  driver_arrived: ["in_progress", "cancelled"],
  in_progress: ["completed"],
  completed: [],
  cancelled: [],
};

export function transitionRide(ride: RideRecord, next: RideStatus): RideRecord {
  if (!allowedTransitions[ride.status].includes(next)) {
    throw new Error(`Invalid ride transition: ${ride.status} -> ${next}`);
  }
  if (next === "completed") {
    throw new Error("A ride can only complete through verified meter evidence.");
  }
  return Object.freeze({ id: ride.id, status: next });
}

export async function completeRideWithMeterEvidence(
  ride: RideRecord,
  reading: MeterReadingEnvelope,
  verifier: MeterEvidenceVerifier,
  now: Date,
): Promise<RideRecord & { meterEvidence: MeterVerificationResult }> {
  if (ride.status !== "in_progress") {
    throw new Error("Only an in-progress ride can be completed.");
  }
  if (!reading.deviceId.trim() || !reading.transactionReference.trim() ||
    !reading.signedPayload.trim() || !Number.isSafeInteger(reading.amountMinor) ||
    reading.amountMinor <= 0 || reading.currency !== "TRY" ||
    !Number.isFinite(reading.capturedAt.getTime()) ||
    !Number.isFinite(now.getTime()) || reading.capturedAt > now) {
    throw new TypeError("Meter reading envelope is invalid.");
  }

  const evidence = await verifier.verify(reading);
  if (!evidence.verified || !evidence.providerId.trim() ||
    !Number.isFinite(evidence.verifiedAt.getTime()) || evidence.verifiedAt > now) {
    throw new Error("Meter device evidence could not be verified.");
  }

  return Object.freeze({
    id: ride.id,
    status: "completed" as const,
    meterEvidence: Object.freeze({ ...evidence }),
  });
}
