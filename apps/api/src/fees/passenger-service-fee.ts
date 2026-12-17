export interface PassengerServiceFeeSettings {
  enabled: boolean;
  amountMinor: number;
  vatRateBps: number;
  version: number;
  updatedBy: string | null;
  updatedAt: Date;
  changeReason: string;
}

export interface PassengerServiceFeeSnapshot {
  enabled: boolean;
  configVersion: number;
  baseMinor: number;
  vatRateBps: number;
  vatMinor: number;
  totalMinor: number;
  currency: "TRY";
}

export function calculatePassengerServiceFee(
  settings: Pick<PassengerServiceFeeSettings, "enabled" | "amountMinor" | "vatRateBps" | "version">,
): PassengerServiceFeeSnapshot {
  if (!Number.isSafeInteger(settings.amountMinor) || settings.amountMinor <= 0 ||
      !Number.isInteger(settings.vatRateBps) || settings.vatRateBps < 0 ||
      settings.vatRateBps > 10_000 ||
      !Number.isSafeInteger(settings.version) || settings.version <= 0) {
    throw new TypeError("Passenger service fee settings are invalid.");
  }

  if (!settings.enabled) {
    return {
      enabled: false,
      configVersion: settings.version,
      baseMinor: 0,
      vatRateBps: settings.vatRateBps,
      vatMinor: 0,
      totalMinor: 0,
      currency: "TRY",
    };
  }

  if (settings.vatRateBps <= 0) {
    throw new TypeError("VAT rate must be configured before enabling the passenger service fee.");
  }

  const numerator = BigInt(settings.amountMinor) * BigInt(settings.vatRateBps);
  const vatMinor = Number((numerator + 5_000n) / 10_000n);
  const totalMinor = settings.amountMinor + vatMinor;
  if (!Number.isSafeInteger(vatMinor) || !Number.isSafeInteger(totalMinor)) {
    throw new RangeError("Passenger service fee exceeds the supported monetary range.");
  }

  return {
    enabled: true,
    configVersion: settings.version,
    baseMinor: settings.amountMinor,
    vatRateBps: settings.vatRateBps,
    vatMinor,
    totalMinor,
    currency: "TRY",
  };
}
