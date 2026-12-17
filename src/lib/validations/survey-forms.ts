import { z } from "zod";
import { idSchema } from "./common";

export const surveyFormSourceCreateSchema = z.object({
  integrationId: idSchema,
  externalResourceId: z.string().trim().min(1).max(500),
  // For Sheets this is a declaration checked against the configured primary Form ID.
  // It is not remote verification; OAuth is not part of this phase.
  linkedFormExternalResourceId: z.string().trim().min(1).max(500).optional(),
}).strict();

export const surveyFormCreateSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
}).strict();

export const directSurveyFormCreateSchema = z.object({
  clientId: idSchema.nullable().optional(),
  name: z.string().trim().min(1).max(200).optional(),
}).strict();

export const importedResponseSchema = z.object({
  sourceExternalResponseId: z.string().trim().min(1).max(500),
  canonicalExternalResponseId: z.string().trim().min(1).max(500).optional(),
  respondentEmail: z.string().trim().email().max(320).optional(),
  submittedAt: z.coerce.date().optional(),
  answers: z.array(z.object({
    questionId: idSchema,
    value: z.unknown().refine((value) => value !== undefined && value !== null, "Answer value is required"),
  }).strict()).min(1),
}).strict();

export const responseReconciliationResolutionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("match"), responseId: idSchema }).strict(),
  z.object({ action: z.literal("promote") }).strict(),
]);
