import type { SmsOtpProvider } from "./auth-service.js";

export type SmsGatewayFetch = typeof fetch;

/**
 * Provider-neutral HTTPS adapter for a TAG Taksi SMS gateway.
 * The gateway must accept the documented JSON contract and deliver the OTP.
 */
export class HttpSmsOtpProvider implements SmsOtpProvider {
  private readonly endpoint: URL;

  constructor(
    endpoint: string,
    private readonly bearerToken: string,
    private readonly fetcher: SmsGatewayFetch = fetch,
  ) {
    const parsed = new URL(endpoint);
    if (
      parsed.protocol !== "https:" ||
      parsed.username.length > 0 ||
      parsed.password.length > 0 ||
      parsed.search.length > 0 ||
      parsed.hash.length > 0
    ) {
      throw new Error("SMS gateway URL must be an HTTPS endpoint without embedded credentials, query or fragment.");
    }
    if (bearerToken.trim().length < 16) {
      throw new Error("SMS gateway bearer token must contain at least 16 characters.");
    }
    this.endpoint = parsed;
  }

  async sendOtp(input: {
    recipientPhoneE164: string;
    code: string;
    expiresInSeconds: number;
    language: "tr" | "en" | "ar";
  }): Promise<void> {
    const response = await this.fetcher(this.endpoint, {
      method: "POST",
      headers: {
        accept: "application/json",
        authorization: `Bearer ${this.bearerToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        recipientPhoneE164: input.recipientPhoneE164,
        code: input.code,
        expiresInSeconds: input.expiresInSeconds,
        language: input.language,
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      throw new Error("Configured SMS gateway rejected OTP delivery.");
    }
  }
}
