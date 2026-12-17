import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().default("0.0.0.0"),
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  DATABASE_URL: z.string().url().optional(),
  OTP_HMAC_SECRET: z.string().min(32).optional(),
  SMS_GATEWAY_URL: z.string().url().optional(),
  SMS_GATEWAY_TOKEN: z.string().min(16).optional(),
}).superRefine((value, context) => {
  const configured = [
    value.OTP_HMAC_SECRET,
    value.SMS_GATEWAY_URL,
    value.SMS_GATEWAY_TOKEN,
  ].filter((item) => item !== undefined).length;

  if (configured !== 0 && configured !== 3) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: "OTP_HMAC_SECRET, SMS_GATEWAY_URL and SMS_GATEWAY_TOKEN must be configured together.",
    });
  }

  if (value.NODE_ENV === "production" && configured !== 3) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Production requires a configured OTP HMAC secret and SMS gateway.",
    });
  }

  if (value.SMS_GATEWAY_URL) {
    const endpoint = new URL(value.SMS_GATEWAY_URL);
    if (
      endpoint.protocol !== "https:" ||
      endpoint.username.length > 0 ||
      endpoint.password.length > 0 ||
      endpoint.search.length > 0 ||
      endpoint.hash.length > 0
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["SMS_GATEWAY_URL"],
        message: "SMS_GATEWAY_URL must be HTTPS and must not contain embedded credentials, query or fragment.",
      });
    }
  }
});

export type AppConfig = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return schema.parse(env);
}
