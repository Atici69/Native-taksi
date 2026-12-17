export interface TariffSnapshot {
  tariffId: string;
  regionCode: string;
  vehicleClass: string;
  effectiveFrom: Date;
  effectiveUntil?: Date;
  openingFareMinor: number;
  perKilometerMinor: number;
  perMinuteMinor: number;
  minimumFareMinor: number;
  sourceReference: string;
}

export interface FareEstimate {
  kind: "estimate";
  binding: false;
  tariffId: string;
  currency: "TRY";
  amountMinor: number;
  distanceMeters: number;
  durationSeconds: number;
  calculatedAt: Date;
}

function positiveSafeInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

export function validateTariff(tariff: TariffSnapshot): void {
  if (!tariff.tariffId.trim() || !tariff.regionCode.trim() ||
    !tariff.vehicleClass.trim() || !tariff.sourceReference.trim()) {
    throw new TypeError("Tariff identity and official source reference are required.");
  }
  for (const amount of [
    tariff.openingFareMinor,
    tariff.perKilometerMinor,
    tariff.perMinuteMinor,
    tariff.minimumFareMinor,
  ]) {
    if (!positiveSafeInteger(amount)) {
      throw new RangeError("Tariff amounts must be non-negative safe integers in kuruş.");
    }
  }
  if (!Number.isFinite(tariff.effectiveFrom.getTime()) ||
    (tariff.effectiveUntil && !Number.isFinite(tariff.effectiveUntil.getTime())) ||
    (tariff.effectiveUntil && tariff.effectiveUntil <= tariff.effectiveFrom)) {
    throw new RangeError("Tariff effective dates are invalid.");
  }
}

export function estimateFare(
  tariff: TariffSnapshot,
  input: { distanceMeters: number; durationSeconds: number; at: Date },
): FareEstimate {
  validateTariff(tariff);
  if (!Number.isSafeInteger(input.distanceMeters) || input.distanceMeters < 0 ||
    !Number.isSafeInteger(input.durationSeconds) || input.durationSeconds < 0 ||
    !Number.isFinite(input.at.getTime())) {
    throw new RangeError("Estimate distance, duration and timestamp must be valid.");
  }
  if (input.at < tariff.effectiveFrom ||
    (tariff.effectiveUntil && input.at >= tariff.effectiveUntil)) {
    throw new RangeError("Tariff is not effective at the estimate timestamp.");
  }

  const billedKilometers = Math.ceil(input.distanceMeters / 1000);
  const billedMinutes = Math.ceil(input.durationSeconds / 60);
  const variable = billedKilometers * tariff.perKilometerMinor +
    billedMinutes * tariff.perMinuteMinor;
  const amountMinor = Math.max(tariff.minimumFareMinor, tariff.openingFareMinor + variable);
  if (!Number.isSafeInteger(amountMinor)) throw new RangeError("Estimated fare exceeds safe integer range.");

  return Object.freeze({
    kind: "estimate",
    binding: false,
    tariffId: tariff.tariffId,
    currency: "TRY",
    amountMinor,
    distanceMeters: input.distanceMeters,
    durationSeconds: input.durationSeconds,
    calculatedAt: new Date(input.at.getTime()),
  });
}
