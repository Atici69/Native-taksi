export interface DriverServiceFeeSettings {
  enabled: boolean;
  rateBps: number;
  vatRateBps: number;
  version: number;
}

export interface DriverServiceFeeSnapshot {
  enabled: boolean;
  configVersion: number;
  rateBps: number;
  vatRateBps: number;
  meterFareMinor: number;
  baseMinor: number;
  vatMinor: number;
  totalMinor: number;
  currency: "TRY";
}

function roundBasisPoints(amountMinor: number, rateBps: number): number {
  const rounded = (BigInt(amountMinor) * BigInt(rateBps) + 5_000n) / 10_000n;
  const result = Number(rounded);
  if (!Number.isSafeInteger(result)) {
    throw new RangeError("Driver service fee exceeds the supported monetary range.");
  }
  return result;
}

export function calculateDriverServiceFee(
  settings: DriverServiceFeeSettings,
  meterFareMinor: number,
): DriverServiceFeeSnapshot {
  if (!Number.isSafeInteger(meterFareMinor) || meterFareMinor <= 0 ||
    !Number.isInteger(settings.rateBps) || settings.rateBps < 0 || settings.rateBps > 10_000 ||
    !Number.isInteger(settings.vatRateBps) || settings.vatRateBps < 0 || settings.vatRateBps > 10_000 ||
    !Number.isSafeInteger(settings.version) || settings.version <= 0) {
    throw new TypeError("Driver service fee input is invalid.");
  }

  if (!settings.enabled) {
    return {
      enabled: false,
      configVersion: settings.version,
      rateBps: settings.rateBps,
      vatRateBps: settings.vatRateBps,
      meterFareMinor,
      baseMinor: 0,
      vatMinor: 0,
      totalMinor: 0,
      currency: "TRY",
    };
  }

  if (settings.rateBps <= 0 || settings.vatRateBps <= 0) {
    throw new TypeError("Driver service fee rate and VAT must be configured before enabling collection.");
  }

  const baseMinor = roundBasisPoints(meterFareMinor, settings.rateBps);
  const vatMinor = roundBasisPoints(baseMinor, settings.vatRateBps);
  const totalMinor = baseMinor + vatMinor;
  if (!Number.isSafeInteger(totalMinor)) {
    throw new RangeError("Driver service fee exceeds the supported monetary range.");
  }

  return {
    enabled: true,
    configVersion: settings.version,
    rateBps: settings.rateBps,
    vatRateBps: settings.vatRateBps,
    meterFareMinor,
    baseMinor,
    vatMinor,
    totalMinor,
    currency: "TRY",
  };
}
