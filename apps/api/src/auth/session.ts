import { createHash, randomBytes } from "node:crypto";

export type SessionTokenType = "access" | "refresh";

export interface IssuedSessionTokens {
  accessToken: string;
  refreshToken: string;
  accessTokenHash: string;
  refreshTokenHash: string;
  accessExpiresAt: Date;
  refreshExpiresAt: Date;
}

export function hashSessionToken(token: string): string {
  if (!token.trim()) throw new TypeError("Session token is required.");
  return createHash("sha256").update(token).digest("hex");
}

export function issueSessionTokens(
  now: Date,
  accessTtlSeconds = 900,
  refreshTtlSeconds = 2_592_000,
): IssuedSessionTokens {
  if (!Number.isFinite(now.getTime()) ||
    !Number.isInteger(accessTtlSeconds) || accessTtlSeconds < 60 ||
    !Number.isInteger(refreshTtlSeconds) || refreshTtlSeconds <= accessTtlSeconds) {
    throw new RangeError("Session token expiry policy is invalid.");
  }
  const accessToken = randomBytes(32).toString("base64url");
  const refreshToken = randomBytes(48).toString("base64url");
  return Object.freeze({
    accessToken,
    refreshToken,
    accessTokenHash: hashSessionToken(accessToken),
    refreshTokenHash: hashSessionToken(refreshToken),
    accessExpiresAt: new Date(now.getTime() + accessTtlSeconds * 1000),
    refreshExpiresAt: new Date(now.getTime() + refreshTtlSeconds * 1000),
  });
}
