import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().default("0.0.0.0"),
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  DATABASE_URL: z.string().url().optional(),
  TRANSLATION_API_URL: z.string().url().optional(),
  TRANSLATION_API_TOKEN: z.string().min(1).max(4096).optional(),
  FCM_SERVICE_ACCOUNT_JSON: z.string().min(1).max(20000).optional(),
}).superRefine((value, context) => {
  const hasUrl = Boolean(value.TRANSLATION_API_URL);
  const hasToken = Boolean(value.TRANSLATION_API_TOKEN);
  if (hasUrl !== hasToken) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: "TRANSLATION_API_URL and TRANSLATION_API_TOKEN must be configured together.",
    });
  }
  if (value.TRANSLATION_API_URL) {
    try {
      const endpoint = new URL(value.TRANSLATION_API_URL);
      if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password ||
        endpoint.search || endpoint.hash) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: "TRANSLATION_API_URL must be HTTPS without embedded credentials, query or fragment.",
          path: ["TRANSLATION_API_URL"],
        });
      }
    } catch {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "TRANSLATION_API_URL is invalid.",
        path: ["TRANSLATION_API_URL"],
      });
    }
  }
});

export type AppConfig = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return schema.parse(env);
}
