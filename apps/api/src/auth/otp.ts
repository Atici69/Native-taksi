import { createHmac, randomInt, timingSafeEqual } from "node:crypto";

export interface OtpChallenge {
  id: string;
  phoneE164: string;
  codeHash: string;
  expiresAt: Date;
  attempts: number;
  maxAttempts: number;
  consumedAt?: Date;
}

export type OtpVerificationStatus = "verified" | "invalid" | "expired" | "locked" | "consumed";

export function generateOtpCode(): string {
  return randomInt(100_000, 1_000_000).toString();
}

export function hashOtp(challengeId: string, phoneE164: string, code: string, secret: string): string {
  if (secret.length < 32) throw new Error("OTP HMAC secret must contain at least 32 characters.");
  return createHmac("sha256", secret)
    .update(`${challengeId}:${phoneE164}:${code}`)
    .digest("hex");
}

export function createOtpChallenge(input: {
  id: string;
  phoneE164: string;
  code: string;
  secret: string;
  now: Date;
  ttlSeconds?: number;
  maxAttempts?: number;
}): OtpChallenge {
  if (!/^\+[1-9]\d{7,14}$/.test(input.phoneE164)) throw new TypeError("Phone number must use E.164 format.");
  if (!/^\d{6}$/.test(input.code)) throw new TypeError("OTP must contain exactly six digits.");
  if (!input.id.trim() || !Number.isFinite(input.now.getTime())) throw new TypeError("Challenge identity and time are required.");
  const ttl = input.ttlSeconds ?? 300;
  const maxAttempts = input.maxAttempts ?? 5;
  if (!Number.isInteger(ttl) || ttl < 60 || ttl > 600 ||
    !Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 10) {
    throw new RangeError("OTP expiry or attempt policy is invalid.");
  }
  return Object.freeze({
    id: input.id,
    phoneE164: input.phoneE164,
    codeHash: hashOtp(input.id, input.phoneE164, input.code, input.secret),
    expiresAt: new Date(input.now.getTime() + ttl * 1000),
    attempts: 0,
    maxAttempts,
  });
}

export function verifyOtpChallenge(
  challenge: OtpChallenge,
  suppliedCode: string,
  secret: string,
  now: Date,
): { status: OtpVerificationStatus; challenge: OtpChallenge } {
  if (challenge.consumedAt) return { status: "consumed", challenge };
  if (now >= challenge.expiresAt) return { status: "expired", challenge };
  if (challenge.attempts >= challenge.maxAttempts) return { status: "locked", challenge };

  const candidate = hashOtp(challenge.id, challenge.phoneE164, suppliedCode, secret);
  const expectedBuffer = Buffer.from(challenge.codeHash, "hex");
  const candidateBuffer = Buffer.from(candidate, "hex");
  const matches = expectedBuffer.length === candidateBuffer.length &&
    timingSafeEqual(expectedBuffer, candidateBuffer);

  if (!matches) {
    const attempts = challenge.attempts + 1;
    return {
      status: attempts >= challenge.maxAttempts ? "locked" : "invalid",
      challenge: Object.freeze({ ...challenge, attempts }),
    };
  }

  return {
    status: "verified",
    challenge: Object.freeze({ ...challenge, consumedAt: new Date(now.getTime()) }),
  };
}
