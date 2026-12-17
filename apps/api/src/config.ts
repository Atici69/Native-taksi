import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().default("0.0.0.0"),
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  DATABASE_URL: z.string().url().optional(),
  OTP_HMAC_SECRET: z.string().min(32).optional(),
  SMS_OTP_ENDPOINT: z.string().url().optional(),
  SMS_OTP_API_KEY: z.string().min(16).optional(),
  SMS_OTP_SENDER: z.string().min(1).max(32).optional(),
});

export type AppConfig = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return schema.parse(env);
}