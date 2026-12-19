import { z } from "zod";

export const supportedLanguageSchema = z.enum(["tr", "en", "ar"]);
export const phoneE164Schema = z.string().regex(/^\+[1-9]\d{7,14}$/, "Phone number must use E.164 format.");

export const createPassengerProfileSchema = z.object({
  phoneE164: phoneE164Schema,
  preferredLanguage: supportedLanguageSchema.default("tr"),
}).strict();

export const submitDriverApplicationSchema = z.object({
  legalName: z.string().trim().min(2).max(120),
  vehicle: z.object({
    plateNumber: z.string().trim().min(5).max(16),
    make: z.string().trim().min(1).max(80),
    model: z.string().trim().min(1).max(80),
    modelYear: z.number().int().min(1980).max(2100).optional(),
  }).strict(),
  documentReferences: z.array(z.string().uuid()).min(1).max(20),
}).strict();

export type CreatePassengerProfile = z.infer<typeof createPassengerProfileSchema>;
export type SubmitDriverApplication = z.infer<typeof submitDriverApplicationSchema>;
