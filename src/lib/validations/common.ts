import { z } from "zod";

export const idSchema = z.string().trim().min(1).max(191);
export const companyIdSchema = idSchema;
export const clientCreateSchema = z.object({
  name: z.string().trim().min(1).max(200),
  email: z.string().trim().email().max(320).optional(),
  externalId: z.string().trim().min(1).max(191).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
}).strict();

export const solutionCreateSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(4000).optional(),
}).strict();

export const surveyCreateSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(4000).optional(),
}).strict();

export const actionPlanCreateSchema = z.object({
  responseId: idSchema,
  feedbackAnswerId: idSchema.optional(),
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(4000).optional(),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).default("MEDIUM"),
  dueAt: z.coerce.date().optional(),
  assigneeMembershipId: idSchema.optional(),
}).strict();

export const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: idSchema.optional(),
}).strict();
