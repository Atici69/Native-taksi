import { OtpDeliveryError, type SmsOtpProvider } from "./auth-service.js";

export type SmsFetch = (input: string | URL, init?: RequestInit) => Promise<Response>;

export class HttpSmsOtpProvider implements SmsOtpProvider {
  private readonly endpoint: URL;

  constructor(
    endpoint: string,
    private readonly apiKey: string,
    private readonly senderId?: string,
    private readonly fetcher: SmsFetch = fetch,
  ) {
    this.endpoint = new URL(endpoint);
    if (this.endpoint.protocol !== "https:" || this.endpoint.username || this.endpoint.password) {
      throw new TypeError("SMS OTP endpoint must use HTTPS and must not embed credentials.");
    }
    if (apiKey.trim().length < 16) {
      throw new TypeError("SMS OTP API key is not configured.");
    }
  }

  async sendOtp(input: {
    recipientPhoneE164: string;
    code: string;
    expiresInSeconds: number;
    language: "tr" | "en" | "ar";
  }): Promise<void> {
    try {
      const response = await this.fetcher(this.endpoint, {
        method: "POST",
        redirect: "error",
        headers: {
          authorization: `Bearer ${this.apiKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          recipientPhoneE164: input.recipientPhoneE164,
          code: input.code,
          expiresInSeconds: input.expiresInSeconds,
          language: input.language,
          ...(this.senderId ? { senderId: this.senderId } : {}),
        }),
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) throw new Error("SMS relay rejected the delivery request.");
    } catch {
      throw new OtpDeliveryError();
    }
  }
}

export class UnavailableSmsOtpProvider implements SmsOtpProvider {
  async sendOtp(_input: Parameters<SmsOtpProvider["sendOtp"]>[0]): Promise<void> {
    throw new OtpDeliveryError();
  }
}
