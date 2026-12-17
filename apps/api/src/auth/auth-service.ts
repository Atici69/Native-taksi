import { generateOtpCode } from "./otp.js";
import { PostgresAuthRepository, type AuthSessionReceipt, type OtpChallengeReceipt, type OtpLoginResult } from "./postgres-auth-repository.js";

export interface SmsOtpProvider {
  sendOtp(input: {
    recipientPhoneE164: string;
    code: string;
    expiresInSeconds: number;
    language: "tr" | "en" | "ar";
  }): Promise<void>;
}

export class OtpDeliveryError extends Error {
  constructor() {
    super("One-time passcode delivery is temporarily unavailable.");
    this.name = "OtpDeliveryError";
  }
}

export class AuthService {
  constructor(
    private readonly repository: PostgresAuthRepository,
    private readonly smsProvider: SmsOtpProvider,
    private readonly hmacSecret: string,
  ) {
    if (hmacSecret.length < 32) throw new Error("OTP HMAC secret must contain at least 32 characters.");
  }

  async requestOtp(input: {
    phoneE164: string;
    ipAddress: string;
    now: Date;
    language?: "tr" | "en" | "ar" | undefined;
  }): Promise<OtpChallengeReceipt> {
    const code = generateOtpCode();
    const challenge = await this.repository.createOtpChallenge({
      phoneE164: input.phoneE164,
      code,
      hmacSecret: this.hmacSecret,
      ipAddress: input.ipAddress,
      now: input.now,
    });
    try {
      await this.smsProvider.sendOtp({
        recipientPhoneE164: input.phoneE164,
        code,
        expiresInSeconds: 300,
        language: input.language ?? "tr",
      });
    } catch {
      await this.repository.invalidateOtpChallenge(challenge.challengeId, input.now);
      throw new OtpDeliveryError();
    }
    return challenge;
  }

  verifyOtp(input: {
    challengeId: string;
    phoneE164: string;
    code: string;
    ipAddress: string;
    now: Date;
  }): Promise<OtpLoginResult> {
    return this.repository.verifyOtpAndCreateSession({
      ...input,
      hmacSecret: this.hmacSecret,
    });
  }

  refresh(refreshToken: string, now: Date): Promise<AuthSessionReceipt> {
    return this.repository.rotateRefreshToken(refreshToken, now);
  }
}
