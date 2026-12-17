import { createSign } from "node:crypto";

interface GoogleServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri?: string;
}

export interface PushMessage {
  token: string;
  notificationId: string;
  idempotencyKey: string;
  templateKey: string;
  language: "tr" | "en" | "ar";
  variables: Record<string, unknown>;
}

export interface PushProvider {
  send(message: PushMessage): Promise<{ providerId: string; providerMessageId: string }>;
}

function base64Url(value: string | Buffer): string {
  return Buffer.from(value).toString("base64url");
}

export class FcmPushProvider implements PushProvider {
  private readonly account: GoogleServiceAccount;
  private accessToken?: { value: string; expiresAt: number };
  private readonly fetcher: typeof fetch;

  constructor(
    serviceAccountJson: string,
    options: { fetcher?: typeof fetch; now?: () => number } = {},
  ) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(serviceAccountJson);
    } catch {
      throw new TypeError("FCM service account JSON is invalid.");
    }
    if (!parsed || typeof parsed !== "object") {
      throw new TypeError("FCM service account JSON is invalid.");
    }
    const account = parsed as Partial<GoogleServiceAccount>;
    if (!account.project_id?.trim() || !account.client_email?.includes("@") ||
      !account.private_key?.includes("BEGIN PRIVATE KEY")) {
      throw new TypeError("FCM service account is missing required credentials.");
    }
    const tokenUri = account.token_uri ?? "https://oauth2.googleapis.com/token";
    const tokenUrl = new URL(tokenUri);
    if (tokenUrl.protocol !== "https:" || tokenUrl.hostname !== "oauth2.googleapis.com" ||
      tokenUrl.username || tokenUrl.password || tokenUrl.search || tokenUrl.hash) {
      throw new TypeError("FCM OAuth token URI is not allowed.");
    }
    this.account = { ...account, token_uri: tokenUri } as GoogleServiceAccount;
    this.fetcher = options.fetcher ?? fetch;
    this.now = options.now ?? Date.now;
  }

  private readonly now: () => number;

  private async getAccessToken(): Promise<string> {
    const now = this.now();
    if (this.accessToken && this.accessToken.expiresAt > now + 60_000) {
      return this.accessToken.value;
    }
    const issuedAt = Math.floor(now / 1000);
    const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
    const claim = base64Url(JSON.stringify({
      iss: this.account.client_email,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: this.account.token_uri,
      iat: issuedAt,
      exp: issuedAt + 3600,
    }));
    const unsigned = `${header}.${claim}`;
    const signer = createSign("RSA-SHA256");
    signer.update(unsigned);
    signer.end();
    const assertion = `${unsigned}.${signer.sign(this.account.private_key).toString("base64url")}`;
    const response = await this.fetcher(this.account.token_uri!, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(5_000),
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }),
    });
    if (!response.ok) throw new Error(`FCM OAuth failed (HTTP ${response.status}).`);
    const payload: unknown = await response.json();
    if (!payload || typeof payload !== "object" ||
      typeof (payload as { access_token?: unknown }).access_token !== "string" ||
      typeof (payload as { expires_in?: unknown }).expires_in !== "number") {
      throw new Error("FCM OAuth response is invalid.");
    }
    const value = (payload as { access_token: string }).access_token;
    const expiresIn = (payload as { expires_in: number }).expires_in;
    if (!value.trim() || !Number.isFinite(expiresIn) || expiresIn < 120) {
      throw new Error("FCM OAuth response has invalid token lifetime.");
    }
    this.accessToken = { value, expiresAt: now + expiresIn * 1000 };
    return value;
  }

  async send(message: PushMessage): Promise<{ providerId: string; providerMessageId: string }> {
    if (!message.token.trim() || !message.notificationId.trim() ||
      !message.idempotencyKey.trim() || !/^[a-z][a-z0-9_.-]{1,79}$/.test(message.templateKey)) {
      throw new TypeError("FCM push message is invalid.");
    }
    const token = await this.getAccessToken();
    const response = await this.fetcher(
      `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(this.account.project_id)}/messages:send`,
      {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(8_000),
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          message: {
            token: message.token,
            notification: {
              title: "TAG Taksi",
              body: message.language === "ar"
                ? "لديك إشعار جديد"
                : message.language === "en"
                  ? "You have a new notification"
                  : "Yeni bir bildiriminiz var",
            },
            data: {
              notificationId: message.notificationId,
              idempotencyKey: message.idempotencyKey,
              templateKey: message.templateKey,
              language: message.language,
              variables: JSON.stringify(message.variables),
            },
            android: { priority: "HIGH" },
            apns: { payload: { aps: { "content-available": 1 } } },
          },
        }),
      },
    );
    if (!response.ok) throw new Error(`FCM delivery failed (HTTP ${response.status}).`);
    const payload: unknown = await response.json();
    const name = payload && typeof payload === "object"
      ? (payload as { name?: unknown }).name
      : undefined;
    if (typeof name !== "string" || !name.trim()) {
      throw new Error("FCM delivery response is missing message identity.");
    }
    return { providerId: "firebase-cloud-messaging", providerMessageId: name };
  }
}
